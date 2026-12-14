import { z } from "zod/v4";
import { eq, sql } from "drizzle-orm";
import { getLlm, log, normalizeFirm, registerFakeHandler, type ApplicationStatus, type CostMeter, type LlmClient } from "@plug/core";
import { schema as s } from "@plug/db";
import { renderAlert } from "@plug/email";
import { env } from "@plug/core";
import { addEvent } from "./checks";
import type { WorkerDeps } from "./deps";

export const INBOUND_TASK = "inbound.classify";
export const INBOUND_KINDS = ["confirmation", "assessment", "interview", "rejection", "offer", "other"] as const;
export type InboundKind = (typeof INBOUND_KINDS)[number];

export const InboundSchema = z.object({
  kind: z.enum(INBOUND_KINDS),
  firm: z.string().nullable(),
  role: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type InboundClassification = z.infer<typeof InboundSchema>;

export interface InboundInput { from: string; subject: string; body: string; knownFirms: string[]; knownRoles: string[] }

const SYSTEM = `You classify recruiting emails a student forwarded to Plug. Kinds: confirmation (application received),
assessment (online test, coding challenge, recorded video interview), interview (invitation to a live interview or
superday), rejection, offer, other. Extract the employer and the role when stated. Prefer names from knownFirms and
knownRoles when the email refers to them. Use null when unsure.`;

// ---------- deterministic offline classifier ----------

const RULES: Array<[InboundKind, RegExp]> = [
  ["offer", /\b(offer letter|pleased to (extend|offer)|(would|'d) like to (extend|offer) you|offer of (employment|internship)|formal offer|congratulations[^.]{0,80}\boffer\b)/i],
  ["rejection", /(unfortunately|regret to (inform|let you know)|not (be )?moving forward|decided (not )?to (pursue|move forward with) other|will not be (moving|proceeding)|position has been filled|not (been )?selected|unable to offer you|decided to go with other)/i],
  ["assessment", /(assessment|hirevue|codesignal|hackerrank|online (test|challenge)|coding (challenge|test)|aptitude|pymetrics|game-based|numerical reasoning|video interview|recorded interview|one-way interview)/i],
  ["interview", /(interview|superday|super day|next round|phone screen|meet (with )?(our|the) team|schedule (a|your) (call|chat|conversation|time))/i],
  ["confirmation", /(thank(s| you) for (applying|your application|submitting|your interest)|(we('ve| have)|has been) received|application (has been )?(received|submitted)|successfully (submitted|applied))/i],
];

export function classifyByKeywords(i: InboundInput): InboundClassification {
  const text = `${i.subject}\n${i.body}`;
  const kind = RULES.find(([, re]) => re.test(text))?.[0] ?? "other";
  const lower = `${i.from}\n${text}`.toLowerCase();
  const fromDomain = (i.from.match(/@([a-z0-9.-]+)/i)?.[1] ?? "").toLowerCase();
  let firm = i.knownFirms.find((f) => lower.includes(f.toLowerCase()))
    ?? i.knownFirms.find((f) => normalizeFirm(f) && lower.includes(normalizeFirm(f)))
    ?? i.knownFirms.find((f) => fromDomain.includes(normalizeFirm(f).replace(/\s+/g, "")))
    ?? null;
  if (!firm) firm = text.match(/(?:at|to|from|with|join) ((?:[A-Z][\w&.'-]+)(?: [A-Z][\w&.'-]+){0,3})/)?.[1] ?? null;
  let role = i.knownRoles.find((r) => lower.includes(r.toLowerCase())) ?? null;
  if (!role) role = text.match(/(?:for|the) (?:the )?([A-Z][\w &/-]{3,60}?) (?:position|role|program|internship)\b/)?.[1] ?? null;
  return { kind, firm, role, confidence: kind === "other" ? 0.4 : 0.85 };
}

registerFakeHandler(INBOUND_TASK, (req) => classifyByKeywords(req.input as InboundInput));

export async function classifyInbound(input: InboundInput, llm: LlmClient = getLlm(), meter?: CostMeter): Promise<InboundClassification> {
  const { data, usage } = await llm.json({
    task: INBOUND_TASK, tier: "fast", system: SYSTEM, cacheSystem: true, schema: InboundSchema, input, maxTokens: 300,
    prompt: `From: ${input.from}\nSubject: ${input.subject}\n\n${input.body.slice(0, 6000)}\n\nknownFirms: ${JSON.stringify(input.knownFirms)}\nknownRoles: ${JSON.stringify(input.knownRoles)}`,
  });
  meter?.add(usage);
  return data;
}

// ---------- placing it on the tracker ----------

const RANK: Partial<Record<ApplicationStatus, number>> = {
  found: 0, drafted: 1, queued: 1, needs_you: 1, failed: 1, skipped: 1, submitting: 2, submitted: 2, assessment: 3, interview: 4, offer: 6, rejected: 5, closed: 5,
};
const TARGET: Record<InboundKind, ApplicationStatus | null> = { confirmation: "submitted", assessment: "assessment", interview: "interview", rejection: "rejected", offer: "offer", other: null };
export const STATUS_LABEL: Record<InboundKind, string> = {
  confirmation: "Application confirmed", assessment: "Assessment invite", interview: "Interview invite", rejection: "Not moving forward", offer: "Offer", other: "Email from the firm",
};

function tokens(t: string) {
  return new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2));
}

export interface InboundOutcome {
  classification: InboundKind;
  firm: string | null;
  role: string | null;
  applicationId: string | null;
  placed: boolean;
  statusFrom?: string;
  statusTo?: string;
}

/** Classify a forwarded status email, match it to an application by firm (and role), and move the card. */
export async function handleInboundEmail(id: string, deps: Pick<WorkerDeps, "db" | "storage" | "llm" | "sendEmail" | "now">): Promise<InboundOutcome> {
  const { db } = deps;
  const [row] = await db.select().from(s.inboundEmails).where(eq(s.inboundEmails.id, id));
  if (!row) throw new Error(`no inbound email ${id}`);
  let body = row.bodyText ?? "";
  if (!body && row.rawPath) body = (await deps.storage.get("inbound", row.rawPath))?.data.toString("utf8") ?? "";

  const apps = row.userId ? await db.select({ id: s.applications.id, status: s.applications.status, submittedAt: s.applications.submittedAt, updatedAt: s.applications.updatedAt, title: s.programs.title, firm: s.firms.name, confirmation: s.applications.confirmation })
    .from(s.applications).innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .where(eq(s.applications.userId, row.userId)) : [];
  const input: InboundInput = { from: row.fromAddr ?? "", subject: row.subject ?? "", body: body.slice(0, 8000), knownFirms: [...new Set(apps.map((a) => a.firm))], knownRoles: [...new Set(apps.map((a) => a.title))] };
  const c = await classifyInbound(input, deps.llm);

  // Match: same firm; then the closest role title; then the most recently submitted.
  let match: (typeof apps)[number] | null = null;
  if (c.firm) {
    const sameFirm = apps.filter((a) => normalizeFirm(a.firm) === normalizeFirm(c.firm!) || normalizeFirm(c.firm!).includes(normalizeFirm(a.firm)));
    const score = (a: (typeof apps)[number]) => {
      let sc = 0;
      if (c.role) { const rt = tokens(c.role); for (const t of tokens(a.title)) if (rt.has(t)) sc += 10; }
      if (a.submittedAt) sc += 5;
      return sc + new Date(a.submittedAt ?? a.updatedAt).getTime() / 1e13;
    };
    match = sameFirm.sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  const out: InboundOutcome = { classification: c.kind, firm: c.firm, role: c.role, applicationId: match?.id ?? null, placed: !!match };
  await db.update(s.inboundEmails).set({ classification: c.kind, firmGuess: c.firm, roleGuess: c.role, applicationId: match?.id ?? null, placed: !!match }).where(eq(s.inboundEmails.id, id));
  if (!match) return out;

  const target = TARGET[c.kind];
  const from = match.status as ApplicationStatus;
  let to: ApplicationStatus = from;
  if (target) {
    if (target === "rejected") to = from === "offer" ? from : "rejected";
    else if ((RANK[target] ?? 0) > (RANK[from] ?? 0) || from === "rejected" && target === "offer") to = target;
  }
  const now = deps.now().toISOString();
  if (to !== from) {
    await db.update(s.applications).set({
      status: to, updatedAt: now,
      ...(to === "submitted" && !match.submittedAt ? { submittedAt: row.receivedAt } : {}),
      ...(c.kind === "confirmation" && !match.confirmation ? { confirmation: { kind: "email", text: (row.subject ?? "").slice(0, 300), capturedAt: now } } : {}),
    }).where(eq(s.applications.id, match.id));
  } else if (c.kind === "confirmation" && !match.confirmation) {
    await db.update(s.applications).set({ confirmation: { kind: "email", text: (row.subject ?? "").slice(0, 300), capturedAt: now } }).where(eq(s.applications.id, match.id));
  }
  await addEvent(db, match.id, "status", { from, to, kind: c.kind, label: STATUS_LABEL[c.kind], inboundEmailId: id, subject: row.subject });
  out.statusFrom = from;
  out.statusTo = to;

  // Instant alert for interview invites, opt-in.
  if (c.kind === "interview" && row.userId) {
    const r = (await db.execute(sql`select p.instant_alerts, u.email, sp.first_name from users u left join preferences p on p.user_id = u.id left join student_profiles sp on sp.user_id = u.id where u.id = ${row.userId}`)) as unknown as Array<{ instant_alerts: boolean | null; email: string; first_name: string | null }>;
    if (r[0]?.instant_alerts) {
      try {
        const e = await renderAlert({ kind: "interview", firstName: r[0].first_name ?? "there", firm: match.firm, title: match.title, detail: `${match.firm} sent an interview invite for ${match.title}. It's on your tracker; reply to them from your own inbox.`, url: `${env.appUrl}/tracker` });
        await deps.sendEmail({ to: r[0].email, subject: e.subject, html: e.html, text: e.text } as any);
      } catch (err) {
        log.warn("interview alert failed", { error: (err as Error).message });
      }
    }
  }
  return out;
}
