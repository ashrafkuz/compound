// Stub engine for worker tests: a simulated ATS (forms, blockers, submissions), a drafter that only uses
// the student's own records, and a submit guard that refuses anything but the mock ATS host.
import type { AtsType, DraftedAnswer, FillPlan, FormField, FormSchema, StudentContext } from "@plug/core";
import { FakeLlm } from "@plug/core";
import { getDb, getStorage, schema as s } from "@plug/db";
import { eq } from "drizzle-orm";
import type { AtsAdapterLike, BrowserSession, PartialDeps } from "../src/deps";

export interface StubSubmission { url: string; values: FillPlan["values"]; at: number }

export interface StubAtsOptions {
  /** Called after fill and before the submit click (e.g. to flip a kill switch mid-flight). */
  onFill?: (url: string) => Promise<void> | void;
  /** Slow down submit to widen race windows. */
  submitDelayMs?: number;
}

function jobIdOf(url: string) {
  return url.split("/").filter(Boolean).pop() ?? "";
}

function atsOf(url: string): AtsType {
  const m = url.match(/\/(greenhouse|lever|ashby)\//);
  return (m?.[1] as AtsType) ?? "other";
}

export function formFor(url: string, firm = "the firm"): FormSchema {
  const id = jobIdOf(url);
  const n = Number(id.replace(/\D/g, "")) || 0;
  const f = (id: string, label: string, kind: FormField["kind"], profileKey: FormField["profileKey"], required = true, extra: Partial<FormField> = {}): FormField =>
    ({ id, label, kind, required, profileKey, confidence: 0.99, section: profileKey === "custom" ? "custom" : "standard", ...extra });
  const fields: FormField[] = [
    f("first_name", "First Name", "text", "first_name"),
    f("last_name", "Last Name", "text", "last_name"),
    f("email", "Email", "email", "email"),
    f("phone", "Phone", "tel", "phone", false),
    f("resume", "Resume/CV", "file", "resume"),
    f("work_auth", "Are you legally authorized to work in the United States?", "select", "work_auth_us", true, { options: ["Yes", "No"] }),
    f("sponsorship", "Will you now or in the future require sponsorship?", "select", "sponsorship_future", true, { options: ["Yes", "No"] }),
  ];
  if (n % 2 === 0) fields.push(f("q_why", `Why are you interested in ${firm}?`, "textarea", "custom", true, { maxLength: 1500 }));
  else fields.push(f("q_short", "In one sentence, what are you studying?", "text", "custom", true, { maxLength: 200 }));
  if (id.endsWith("9")) fields.push(f("q_ai", "Did you use AI tools to help write this application?", "select", "custom", true, { options: ["Yes", "No"] }));
  return { ats: atsOf(url), url, title: `Job ${id}`, fields };
}

export class StubAts {
  submissions: StubSubmission[] = [];
  opened: string[] = [];
  constructor(public opts: StubAtsOptions = {}) {}

  adapter(name: AtsType): AtsAdapterLike {
    const self = this;
    type Page = { url: string; values: FillPlan["values"]; submitted: boolean };
    const page = (s: BrowserSession) => s.page as Page;
    return {
      name,
      detect: (url) => atsOf(url) === name,
      async open(s, url) { page(s).url = url; self.opened.push(url); },
      async readForm(s) { return formFor(page(s).url, (await firmForUrl(page(s).url)) ?? "the firm"); },
      async fill(s, plan) {
        const form = formFor(page(s).url);
        page(s).values = plan.values;
        const filled = plan.values.map((v) => v.fieldId);
        const missingRequired = form.fields.filter((f) => f.required && !filled.includes(f.id)).map((f) => f.id);
        await self.opts.onFill?.(page(s).url);
        return { filled, missingRequired, errors: [] };
      },
      async screenshot(s) { return [Buffer.from(`PNG ${page(s).url} ${page(s).values.length} fields`)]; },
      async submit(s) {
        if (self.opts.submitDelayMs) await new Promise((r) => setTimeout(r, self.opts.submitDelayMs));
        self.submissions.push({ url: page(s).url, values: page(s).values, at: Date.now() });
        page(s).submitted = true;
        return { ok: true };
      },
      async readConfirmation(s) { return page(s).submitted ? { kind: "page" as const, text: "Thank you for applying. Your application has been received.", url: page(s).url, capturedAt: new Date().toISOString() } : null; },
      async blockers(s) {
        const id = jobIdOf(page(s).url);
        if (id.endsWith("7")) return [{ kind: "captcha" as const, message: "reCAPTCHA on the form" }];
        if (id.endsWith("8")) return [{ kind: "account_wall" as const, message: "Create an account to apply" }];
        return [];
      },
    };
  }
}

async function firmForUrl(url: string): Promise<string | null> {
  const [p] = await getDb().select({ name: s.firms.name }).from(s.programs).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId)).where(eq(s.programs.applyUrl, url));
  return p?.name ?? null;
}

export function stubBuildFillPlan(form: FormSchema, ctx: StudentContext, answers: Array<{ fieldId: string; answer: string }>, resumeFilePath: string | null) {
  const values: FillPlan["values"] = [];
  const wa = ctx.workAuth;
  for (const f of form.fields) {
    let v: string | undefined;
    switch (f.profileKey) {
      case "first_name": v = ctx.profile.firstName; break;
      case "last_name": v = ctx.profile.lastName; break;
      case "email": v = ctx.profile.email; break;
      case "phone": v = ctx.profile.phone ?? undefined; break;
      case "work_auth_us": v = wa ? (wa.status === "us_citizen" || wa.status === "permanent_resident" || wa.status === "visa" ? "Yes" : undefined) : undefined; break;
      case "sponsorship_future": v = wa ? (wa.needsSponsorshipFuture ? "Yes" : "No") : undefined; break;
      case "resume": if (resumeFilePath) values.push({ fieldId: f.id, value: resumeFilePath, filePath: resumeFilePath }); continue;
      case "custom": v = answers.find((a) => a.fieldId === f.id)?.answer; break;
    }
    if (v) values.push({ fieldId: f.id, value: v });
  }
  const have = new Set(values.map((x) => x.fieldId));
  return { plan: { values }, missingRequired: form.fields.filter((f) => f.required && !have.has(f.id)).map((f) => f.id) };
}

export function stubAssertSubmitAllowed(url: string) {
  const u = new URL(url);
  if (u.host !== "localhost:4100" && u.host !== "127.0.0.1:4100") throw new Error(`refusing to submit to ${u.host}`);
}

/** Drafts from the student's own interview answers only, so fact checks hold. */
export async function stubDraftAnswers(args: { ctx: StudentContext; questions: Array<{ fieldId: string; label: string; maxLength?: number }> }): Promise<Array<DraftedAnswer & { fieldId: string }>> {
  return args.questions.map((q) => {
    const ai = /\bAI\b|artificial intelligence/i.test(q.label);
    const short = (q.maxLength ?? 9999) <= 300;
    const answer = ai ? "" : short ? `I study ${args.ctx.profile.majors.join(" and ") || "economics"} at ${args.ctx.profile.school}.` : (args.ctx.interview.whyIndustry ?? "I want to learn how the work gets done.");
    return {
      fieldId: q.fieldId, question: q.label, questionType: ai ? "ai_usage" : short ? "short_factual" : "why_firm", answer,
      evidence: [{ fact: answer.slice(0, 80), source: short ? "profile.majors" : "interview.whyIndustry" }], firmFacts: [],
      factCheck: { ok: true, unsupported: [], claims: [] }, lint: { hard: [], soft: [] }, voiceMatch: 0.8, queueReason: null,
    };
  });
}

export function stubDeps(ats = new StubAts(), extra: Partial<PartialDeps> = {}) {
  const sleeps: number[] = [];
  const deps: PartialDeps = {
    db: getDb(),
    storage: getStorage(),
    llm: new FakeLlm(),
    browser: { open: async () => ({ page: { url: "", values: [], submitted: false }, close: async () => {}, recordingUrl: null }) },
    ats: {
      detectAts: (url) => atsOf(url),
      getAdapter: (name) => (["greenhouse", "lever", "ashby"].includes(name) ? ats.adapter(name) : null),
      buildFillPlan: stubBuildFillPlan,
      assertSubmitAllowed: stubAssertSubmitAllowed,
    },
    drafter: { draftAnswers: stubDraftAnswers as any },
    sleep: async (ms) => { sleeps.push(ms); },
    workerId: "test-worker",
    ...extra,
  };
  return { deps, ats, sleeps };
}
