import { z } from "zod/v4";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  getLlm, hardFilter, LIMITS, normalizeFirm, priorityScore, registerFakeHandler, sha256,
  type CostMeter, type HardFilterResult, type Industry, type LlmClient, type Program, type ProgramType, type StudentContext,
} from "@plug/core";
import { loadPrograms, schema as s, type Db } from "@plug/db";

export const FIT_TASK = "match.fit";

export const FitSchema = z.object({
  scores: z.array(z.object({ programId: z.string(), fit: z.number().int().min(0).max(100), reason: z.string().max(300) })),
});

const TYPE_WORDS: Record<ProgramType, string> = {
  early_insight: "early insight program", diversity: "diversity program", sophomore_internship: "sophomore internship", summer_internship: "summer internship",
  fellowship: "fellowship", case_competition: "case competition", scholarship: "scholarship", research: "research program",
};
const TRACK_WORDS: Record<Industry, string> = {
  finance_ib: "investment banking", finance_st: "sales and trading", finance_am: "asset management", finance_pe_vc: "private equity and venture",
  consulting: "consulting", tech_swe: "software engineering", tech_pm: "product management", tech_data: "data", other: "your field",
};

/** Only what fit scoring needs. No eligibility or contact fields go to the model. */
export function studentSummary(ctx: StudentContext) {
  const r = ctx.resume;
  return {
    classYear: ctx.profile.classYear,
    majors: ctx.profile.majors,
    minors: ctx.profile.minors,
    industries: ctx.preferences.industries,
    programTypes: ctx.preferences.programTypes,
    priorityFirms: ctx.preferences.priorityFirms,
    experience: (r?.experience ?? []).map((e) => ({ org: e.org, title: e.title })),
    leadership: (r?.leadership ?? []).map((e) => ({ org: e.org, title: e.title })),
    skills: r?.skills ?? [],
    awards: r?.awards ?? [],
  };
}

function programSummary(p: Program) {
  return { programId: p.id, firmName: p.firmName, title: p.title, programType: p.programType, track: p.track ?? null, locations: p.locations, description: (p.description ?? "").slice(0, 800) };
}

/** Changes to the student's goals or the program's content change the hash; nothing else does. */
export function fitInputHash(ctx: StudentContext, p: Program): string {
  return sha256(JSON.stringify({ v: 1, st: studentSummary(ctx), p: { ...programSummary(p), programId: undefined } }));
}

const SYSTEM = `You score how well an early-career program fits a college student, 0 to 100, for Plug.
Weigh their stated industries and program types most, then experience and skills, then priority firms.
Write one sentence (max 25 words) in Plug's voice: plain, specific, like an upperclassman friend. Name the
student's real experience only if it appears in their record. No hype, no em dashes, no exclamation marks.`;

/** LLM fit (fast tier) for programs that already passed the hard filters. Batches of 8. */
export async function scoreFit(ctx: StudentContext, programs: Program[], llm: LlmClient = getLlm(), opts: { meter?: CostMeter } = {}): Promise<Array<{ programId: string; fit: number; reason: string }>> {
  const out: Array<{ programId: string; fit: number; reason: string }> = [];
  const student = studentSummary(ctx);
  for (let i = 0; i < programs.length; i += 8) {
    const batch = programs.slice(i, i + 8).map(programSummary);
    const input = { student, programs: batch };
    const { data, usage } = await llm.json({
      task: FIT_TASK, tier: "fast", system: SYSTEM, cacheSystem: true, schema: FitSchema, input, maxTokens: 1500,
      prompt: `Student:\n${JSON.stringify(student)}\n\nPrograms:\n${JSON.stringify(batch)}\n\nReturn a score and reason for every programId.`,
    });
    opts.meter?.add(usage);
    for (const p of batch) {
      const hit = data.scores.find((x) => x.programId === p.programId);
      out.push(hit ? { programId: p.programId, fit: hit.fit, reason: hit.reason.replace(/\s*—\s*/g, ", ") } : { programId: p.programId, fit: 40, reason: "You're eligible. Plug couldn't judge the fit yet, so take a look." });
    }
  }
  return out;
}

// ---------- deterministic offline handler ----------

type FitInput = { student: ReturnType<typeof studentSummary>; programs: Array<ReturnType<typeof programSummary>> };

function trackFamily(t: string | null | undefined) {
  return t ? t.split("_")[0] : null;
}

export function fakeFit(student: FitInput["student"], p: FitInput["programs"][number]): { fit: number; reason: string } {
  let fit = 30;
  const trackHit = !!p.track && student.industries.includes(p.track as Industry);
  const familyHit = !trackHit && !!p.track && student.industries.some((i) => trackFamily(i) === trackFamily(p.track));
  const typeHit = student.programTypes.includes(p.programType as ProgramType);
  const priority = student.priorityFirms.some((f) => normalizeFirm(f) === normalizeFirm(p.firmName));
  const text = `${p.title} ${p.description}`.toLowerCase();
  const skill = student.skills.find((sk) => sk.length > 2 && text.includes(sk.toLowerCase()));
  const major = student.majors.find((m) => text.includes(m.toLowerCase()));
  if (trackHit) fit += 25; else if (familyHit) fit += 12;
  if (typeHit) fit += 20;
  if (priority) fit += 15;
  if (skill || major) fit += 8;
  fit = Math.min(fit, 97);

  const typeWords = TYPE_WORDS[p.programType as ProgramType] ?? "program";
  const trackWords = p.track ? TRACK_WORDS[p.track as Industry] : null;
  const role = student.leadership[0] ?? student.experience[0];
  let reason: string;
  if (priority) reason = `${p.firmName} is on your priority list, and this ${typeWords} is open to you.`;
  else if (trackHit && typeHit) reason = `A ${typeWords} in ${trackWords}, which is exactly what you said you want.`;
  else if (trackHit && role) reason = `It's ${trackWords}, and your ${role.title} role at ${role.org} gives you something real to talk about.`;
  else if (trackHit) reason = `It's ${trackWords}, one of the areas you picked.`;
  else if (typeHit) reason = `A ${typeWords}, the kind of program you asked for, though ${trackWords ?? "the focus"} is outside your top picks.`;
  else if (skill) reason = `Outside your stated goals, but they mention ${skill}, which is on your resume.`;
  else reason = `You're eligible, but it's outside the industries and program types you picked.`;
  return { fit, reason };
}

registerFakeHandler(FIT_TASK, (req) => {
  const i = req.input as FitInput;
  return { scores: i.programs.map((p) => ({ programId: p.programId, ...fakeFit(i.student, p) })) };
});

// ---------- matching with cache ----------

export const SUBMITTED_STATUSES = ["submitting", "submitted", "assessment", "interview", "offer", "rejected"] as const;

export function requisitionKey(p: Pick<Program, "firmId" | "requisitionId" | "id">) {
  return `${p.firmId}:${p.requisitionId ?? p.id}`;
}

export interface MatchResult {
  program: Program;
  fit: number;
  reason: string;
  hidden: boolean;
  unknowns: string[];
  priority: number;
  isNew: boolean;
  eligibility: HardFilterResult;
}

/**
 * Hard filters (deterministic), then LLM fit for eligible programs whose inputs changed since the last
 * score (matches.input_hash). Stores matches; hides fit < 40 unless the student asked to see everything.
 */
export async function matchStudent(db: Db, ctx: StudentContext, opts: { llm?: LlmClient; meter?: CostMeter; now?: Date } = {}): Promise<MatchResult[]> {
  const userId = ctx.profile.userId;
  const now = opts.now ?? new Date();
  const programs = await loadPrograms(db, eq(s.programs.status, "live"));
  const apps = await db.select({ programId: s.applications.programId, requisitionKey: s.applications.requisitionKey, status: s.applications.status })
    .from(s.applications).where(and(eq(s.applications.userId, userId), inArray(s.applications.status, [...SUBMITTED_STATUSES])));
  const appliedRequisitions = new Set(apps.map((a) => a.requisitionKey).filter((x): x is string => !!x));
  const appliedProgramIds = new Set(apps.map((a) => a.programId));

  const eligible: Array<{ p: Program; hf: HardFilterResult; hash: string }> = [];
  const ineligibleIds: string[] = [];
  for (const p of programs) {
    const hf = hardFilter(ctx, p, { now, appliedRequisitions, appliedProgramIds });
    if (hf.eligible) eligible.push({ p, hf, hash: fitInputHash(ctx, p) });
    else if (!hf.reasons.includes("already_applied")) ineligibleIds.push(p.id);
  }

  const existing = await db.select().from(s.matches).where(eq(s.matches.userId, userId));
  const byProgram = new Map(existing.map((m) => [m.programId, m]));
  const toScore = eligible.filter((e) => byProgram.get(e.p.id)?.inputHash !== e.hash).map((e) => e.p);
  const scored = new Map((await (toScore.length ? scoreFit(ctx, toScore, opts.llm ?? getLlm(), { meter: opts.meter }) : Promise.resolve([]))).map((x) => [x.programId, x]));

  const priorityFirms = ctx.preferences.priorityFirms.map(normalizeFirm);
  const results: MatchResult[] = [];
  const nowIso = now.toISOString();
  for (const { p, hf, hash } of eligible) {
    const prev = byProgram.get(p.id);
    const sc = scored.get(p.id) ?? { fit: prev!.fit, reason: prev!.reason };
    const hidden = sc.fit < LIMITS.fitHiddenBelow && !ctx.preferences.showLowFit;
    const priority = priorityScore({ fit: sc.fit, closesAt: p.closesAt, priority: priorityFirms.includes(normalizeFirm(p.firmName)) || ctx.preferences.priorityFirms.includes(p.firmId), foundFirst: p.foundFirst, now });
    await db.insert(s.matches).values({ userId, programId: p.id, fit: sc.fit, reason: sc.reason, hidden, unknowns: hf.unknowns, priority, inputHash: hash })
      .onConflictDoUpdate({ target: [s.matches.userId, s.matches.programId], set: { fit: sc.fit, reason: sc.reason, hidden, unknowns: hf.unknowns, priority, inputHash: hash, updatedAt: nowIso } });
    results.push({ program: p, fit: sc.fit, reason: sc.reason, hidden, unknowns: hf.unknowns, priority, isNew: !prev, eligibility: hf });
  }

  // A program the student is no longer eligible for disappears from their feed, unless there's an application for it.
  if (ineligibleIds.length) {
    await db.delete(s.matches).where(and(eq(s.matches.userId, userId), inArray(s.matches.programId, ineligibleIds),
      sql`not exists (select 1 from applications a where a.user_id = ${s.matches.userId} and a.program_id = ${s.matches.programId})`));
  }
  return results.sort((a, b) => b.priority - a.priority);
}
