import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  CostMeter, cycleFor, decideSubmission, LIMITS, LlmError, log,
  type Blocker, type DraftedAnswer, type FormSchema, type Program, type StudentContext,
} from "@plug/core";
import { loadStudentContext, schema as s } from "@plug/db";
import { addEvent, AI_USAGE_REASON, effectiveLevel, entitlements, needsYouReason, portalName, submissionFacts, UNSUPPORTED_PORTAL_REASON } from "./checks";
import { withDefaults, type BrowserSession, type PartialDeps, type WorkerDeps } from "./deps";
import { matchStudent, requisitionKey, type MatchResult } from "./fit";
import { submitApplication } from "./submit";
import { saveScreenshots } from "./media";
export { saveScreenshots };

export const MAX_DRAFTS_PER_RUN = 25;

export interface RunSummary {
  newMatches: number;
  matches: number;
  drafted: number;
  submitted: number;
  queued: number;
  needsYou: number;
  skipped: number;
  errors: number;
  level: number;
  plan: string;
  stoppedReason?: string | null;
}

/** Download the student's master resume to a temp file the browser can upload. */
async function resumeFilePath(deps: WorkerDeps, ctx: StudentContext): Promise<string | null> {
  if (!ctx.resumeFile) return null;
  const blob = await deps.storage.get("resumes", ctx.resumeFile.path);
  if (!blob) return null;
  const dir = join(tmpdir(), "plug-resumes", ctx.profile.userId);
  await mkdir(dir, { recursive: true });
  const p = join(dir, ctx.resumeFile.filename.replace(/[^\w.\- ]/g, "_"));
  await writeFile(p, blob.data);
  return p;
}

async function draftingInputs(deps: WorkerDeps, userId: string) {
  const bank = await deps.db.select({ questionText: s.answerBank.questionText, questionType: s.answerBank.questionType, answerText: s.answerBank.answerText, firmId: s.answerBank.firmId })
    .from(s.answerBank).where(eq(s.answerBank.userId, userId));
  const hist = await deps.db.select({ questionType: s.applicationAnswers.questionType, answer: s.applicationAnswers.answer, evidence: s.applicationAnswers.evidence })
    .from(s.applicationAnswers).innerJoin(s.applications, eq(s.applications.id, s.applicationAnswers.applicationId))
    .where(eq(s.applications.userId, userId)).orderBy(desc(s.applicationAnswers.createdAt)).limit(LIMITS.sameness.lookback * 2);
  const history = hist.map((h) => ({ questionType: h.questionType ?? "other", answer: h.answer, evidenceSources: Array.isArray(h.evidence) ? (h.evidence as Array<{ source?: string }>).map((e) => e.source ?? "").filter(Boolean) : [] }));
  return { bank, history };
}

interface Counters { submissionsThisRun: number; perFirm: Map<string, number> }

/** Fill one matched program and decide what happens to it. Returns the final status. */
async function processMatch(deps: WorkerDeps, ctx: StudentContext, m: MatchResult, run: { level: 0 | 1 | 2 | 3; meter: CostMeter; resumePath: string | null; counters: Counters; inputs: Awaited<ReturnType<typeof draftingInputs>> }): Promise<{ status: string; drafted: boolean }> {
  const { db } = deps;
  const userId = ctx.profile.userId;
  const p: Program = m.program;
  const now = deps.now();
  const reqKey = requisitionKey(p);
  const cycle = p.title.match(/\b(20\d\d)\b/)?.[1] ?? cycleFor(now);

  const [app] = await db.insert(s.applications).values({
    userId, programId: p.id, status: "found", autopilotLevelUsed: run.level, requisitionKey: reqKey, cycle,
    resumeId: (await db.select({ id: s.resumes.id }).from(s.resumes).where(and(eq(s.resumes.userId, userId), eq(s.resumes.isMaster, true))).limit(1))[0]?.id ?? null,
  }).onConflictDoNothing().returning();
  if (!app) return { status: "exists", drafted: false }; // another run already has it (idempotent per student+program)
  const appId = app.id;
  await addEvent(db, appId, "found", { fit: m.fit, reason: m.reason });

  const setStatus = async (status: string, extra: Partial<typeof s.applications.$inferInsert> = {}) => {
    await db.update(s.applications).set({ status: status as any, updatedAt: deps.now().toISOString(), ...extra }).where(eq(s.applications.id, appId));
  };

  const atsType = deps.ats.detectAts(p.applyUrl) !== "other" ? deps.ats.detectAts(p.applyUrl) : p.atsType;
  const adapter = deps.ats.getAdapter(atsType);
  if (!adapter) {
    await setStatus("needs_you", { needsYouReason: UNSUPPORTED_PORTAL_REASON });
    await addEvent(db, appId, "needs_you", { reason: UNSUPPORTED_PORTAL_REASON, ats: atsType });
    return { status: "needs_you", drafted: false };
  }

  let session: BrowserSession | null = null;
  try {
    session = await deps.browser.open();
    await adapter.open(session, p.applyUrl);
    const blockers: Blocker[] = await adapter.blockers(session);
    let form: FormSchema | null = null;
    // Behind an account wall or login there's no form to read; the student finishes it themselves.
    if (!blockers.some((b) => b.kind === "account_wall" || b.kind === "login")) {
      try { form = await adapter.readForm(session); } catch (e) { if (!blockers.length) throw e; }
    }

    let drafted: Array<DraftedAnswer & { fieldId: string }> = [];
    if (form) {
      await setStatus("found", { formSchema: form });
      // Same set buildFillPlan takes from drafted answers: custom questions, "how did you hear", and fields the
      // form reader wasn't sure about. Never files or EEO (those come only from explicit settings).
      const questions = form.fields.filter((f) => f.kind !== "file" && f.section !== "eeo"
        && (f.profileKey === "custom" || f.profileKey === "how_heard" || f.confidence < LIMITS.formReaderConfidenceThreshold)).map((f) => ({ fieldId: f.id, label: f.label, maxLength: f.maxLength, required: f.required }));
      if (questions.length) {
        // "How did you hear about us?" is answered only from the student's own saved answer, never drafted.
        const howHeard = form.fields.filter((f) => f.profileKey === "how_heard").map((f) => f.id);
        const saved = run.inputs.bank.find((b) => HOW_HEARD_RE.test(b.questionText) && b.answerText.trim());
        const fromBank = saved ? questions.filter((q) => howHeard.includes(q.fieldId)).map((q) => howHeardAnswer(q.fieldId, q.label, saved.answerText.trim())) : [];
        const rest = questions.filter((q) => !fromBank.some((a) => a.fieldId === q.fieldId));
        drafted = rest.length ? await deps.drafter.draftAnswers({ ctx, program: p, questions: rest, bank: run.inputs.bank, history: run.inputs.history, llm: deps.llm, meter: run.meter }) : [];
        // Optional bare fields the drafter chose to leave blank (e.g. "Middle name" with nothing on file).
        drafted = [...fromBank, ...drafted].filter((a) => !(a as { skip?: boolean }).skip);
        for (const a of drafted) {
          await db.insert(s.applicationAnswers).values({
            applicationId: appId, fieldId: a.fieldId, question: a.question, questionType: a.questionType, answer: a.answer, evidence: a.evidence,
            factCheck: a.factCheck, lint: a.lint, voiceMatch: a.voiceMatch, originalAnswer: a.answer,
          });
          run.inputs.history.unshift({ questionType: a.questionType, answer: a.answer, evidenceSources: a.evidence.map((e) => e.source) });
        }
      }
      await setStatus("drafted");
      await addEvent(db, appId, "drafted", { answers: drafted.length, fromBank: drafted.filter((a) => a.fromBank).length });
    }

    if (blockers.length) {
      const reason = needsYouReason(blockers[0]!, portalName(atsType));
      await setStatus("needs_you", { needsYouReason: reason, queueReasons: blockers.map((b) => `${b.kind}: ${b.message}`) });
      await addEvent(db, appId, "needs_you", { reason, blockers });
      return { status: "needs_you", drafted: !!form };
    }
    if (!form) throw new Error("form could not be read");

    const { plan, missingRequired } = deps.ats.buildFillPlan(form, ctx, drafted.map((a) => ({ fieldId: a.fieldId, answer: a.answer })), run.resumePath);
    await setStatus("drafted", { fillPlan: plan });
    const fill = await adapter.fill(session, plan);
    const shots = await saveScreenshots(deps, userId, appId, await adapter.screenshot(session));
    await addEvent(db, appId, "filled", { screenshots: shots, filled: fill.filled.length, missingRequired: fill.missingRequired, errors: fill.errors }, shots[0] ?? null);

    const resumeField = form.fields.find((f) => f.profileKey === "resume");
    const resumeUploaded = !resumeField || (!!plan.values.find((v) => v.fieldId === resumeField.id && v.filePath) && fill.filled.includes(resumeField.id));
    const facts = await submissionFacts(db, { userId, applicationId: appId, firmId: p.firmId, requisitionKey: reqKey, cycle, ats: atsType, level: run.level, now });
    const decision = decideSubmission({
      level: run.level, program: p, eligibility: m.eligibility, workAuthConfirmed: facts.workAuthConfirmed, firmCap: facts.firmCap,
      answers: drafted, form, missingRequired: [...new Set([...missingRequired, ...fill.missingRequired])], resumeUploaded, blockers: [],
      alreadyAppliedToRequisition: facts.alreadyAppliedToRequisition, appsToFirmThisCycle: facts.appsToFirmThisCycle,
      maxRolesPerFirmPerCycle: facts.maxRolesPerFirmPerCycle, submissionsThisRun: run.counters.submissionsThisRun,
      maxSubmissionsPerRun: ctx.preferences.maxSubmissionsPerRun, submissionsToFirmThisRun: run.counters.perFirm.get(p.firmId) ?? 0,
      submissionsThisWeek: facts.submissionsThisWeek + run.counters.submissionsThisRun, firmSeenBefore: facts.firmSeenBefore,
      alwaysReviewEssays: ctx.preferences.alwaysReviewEssays, quiet: facts.quiet, killSwitchOn: facts.killSwitchOn,
      autoSubmitAllowedForUser: facts.autoSubmitAllowedForUser, consentForLevel: facts.consentForLevel,
    });
    await session.close().catch(() => {});
    session = null;

    if (decision.action === "skip") {
      await setStatus("skipped", { queueReasons: decision.reasons });
      await addEvent(db, appId, "skipped", { reasons: decision.reasons });
      return { status: "skipped", drafted: true };
    }
    if (decision.action === "needs_you") {
      const reason = drafted.some((a) => a.questionType === "ai_usage") ? AI_USAGE_REASON : decision.reasons[0] ?? "Needs you";
      await setStatus("needs_you", { needsYouReason: reason, queueReasons: decision.reasons });
      await addEvent(db, appId, "needs_you", { reason, reasons: decision.reasons });
      return { status: "needs_you", drafted: true };
    }
    if (decision.action === "queue") {
      await setStatus("queued", { queueReasons: decision.reasons, capSlot: facts.firmCap !== null });
      await addEvent(db, appId, "queued", { reasons: decision.reasons });
      return { status: "queued", drafted: true };
    }

    run.counters.submissionsThisRun++;
    run.counters.perFirm.set(p.firmId, (run.counters.perFirm.get(p.firmId) ?? 0) + 1);
    await addEvent(db, appId, "auto_submit_decided", { level: run.level });
    if (deps.enqueueSubmit) {
      await deps.enqueueSubmit({ applicationId: appId, userId, approvedBy: "autopilot" });
      return { status: "enqueued", drafted: true };
    }
    const r = await submitApplication(appId, deps, { approvedBy: "autopilot" });
    return { status: r.status, drafted: true };
  } finally {
    if (session) await session.close().catch(() => {});
  }
}

/**
 * One student run: entitlements, matching, then for each new match within the plan's limits create the
 * application, fill it, draft custom answers, screenshot, and submit or queue per decideSubmission.
 */
export async function runStudent(userId: string, partial: PartialDeps): Promise<{ runId: string; summary: RunSummary; costCents: number }> {
  const deps = withDefaults(partial);
  const { db } = deps;
  const now = deps.now();
  const [runRow] = await db.insert(s.runs).values({ userId, startedAt: now.toISOString(), status: "running" }).returning({ id: s.runs.id });
  const runId = runRow!.id;
  const meter = new CostMeter(LIMITS.llmCostPerRunCents.hardStop);
  const summary: RunSummary = { newMatches: 0, matches: 0, drafted: 0, submitted: 0, queued: 0, needsYou: 0, skipped: 0, errors: 0, level: 0, plan: "free", stoppedReason: null };
  let status = "done";
  let error: string | null = null;
  try {
    const ctx = await loadStudentContext(db, userId);
    if (!ctx) throw new Error(`no such user ${userId}`);
    const { plan, seasonStart } = await entitlements(db, userId, now);
    const level = effectiveLevel(ctx.preferences.autopilotLevel, plan);
    summary.level = level;
    summary.plan = plan.code;

    const matches = await matchStudent(db, ctx, { llm: deps.llm, meter, now });
    summary.matches = matches.filter((m) => !m.hidden).length;
    summary.newMatches = matches.filter((m) => m.isNew && !m.hidden).length;

    if (level === 0) {
      summary.stoppedReason = "scout: matching only";
    } else {
      const existingApps = new Set((await db.select({ programId: s.applications.programId }).from(s.applications).where(eq(s.applications.userId, userId))).map((a) => a.programId));
      let candidates = matches.filter((m) => !m.hidden && !existingApps.has(m.program.id));
      const quota = plan.features.draftsPerSeason;
      if (quota !== null) {
        const used = (await db.select({ id: s.applications.id }).from(s.applications).where(and(eq(s.applications.userId, userId), gte(s.applications.createdAt, seasonStart.toISOString())))).length;
        const left = Math.max(0, quota - used);
        if (candidates.length > left) summary.stoppedReason = `free plan: ${quota} drafted applications per season`;
        candidates = candidates.slice(0, left);
      }
      candidates = candidates.slice(0, MAX_DRAFTS_PER_RUN);
      const resumePath = candidates.length ? await resumeFilePath(deps, ctx) : null;
      const inputs = await draftingInputs(deps, userId);
      const counters: Counters = { submissionsThisRun: 0, perFirm: new Map() };
      for (const m of candidates) {
        if (meter.spentCents >= LIMITS.llmCostPerRunCents.hardStop) { summary.stoppedReason = "LLM cost cap for this run"; break; }
        try {
          const r = await processMatch(deps, ctx, m, { level, meter, resumePath, counters, inputs });
          if (r.status === "exists") continue;
          if (r.drafted) summary.drafted++;
          if (r.status === "submitted" || r.status === "enqueued") summary.submitted++;
          else if (r.status === "queued") summary.queued++;
          else if (r.status === "needs_you") summary.needsYou++;
          else if (r.status === "skipped") summary.skipped++;
          else if (r.status === "failed") summary.errors++;
          else summary.queued++; // submit step put it back in the queue (a kill switch or limit tripped at the last check)
        } catch (e) {
          if (e instanceof LlmError && /cost cap/.test(e.message)) { summary.stoppedReason = "LLM cost cap for this run"; await markFailed(deps, userId, m.program.id, e); break; }
          summary.errors++;
          log.error("run: application failed", { userId, programId: m.program.id, error: (e as Error).message });
          await markFailed(deps, userId, m.program.id, e);
        }
      }
    }
  } catch (e) {
    status = "error";
    error = (e as Error).message;
    summary.errors++;
    log.error("run failed", { userId, error });
  }
  await db.update(s.runs).set({ finishedAt: deps.now().toISOString(), status, summary: summary as any, costCents: Math.round(meter.spentCents * 100) / 100, error })
    .where(eq(s.runs.id, runId));
  return { runId, summary, costCents: meter.spentCents };
}

async function markFailed(deps: WorkerDeps, userId: string, programId: string, e: unknown) {
  const [app] = await deps.db.select({ id: s.applications.id, status: s.applications.status }).from(s.applications)
    .where(and(eq(s.applications.userId, userId), eq(s.applications.programId, programId)));
  if (!app || !["found", "drafted"].includes(app.status)) return;
  await deps.db.update(s.applications).set({ status: "failed", queueReasons: [(e as Error).message.slice(0, 200)] }).where(eq(s.applications.id, app.id));
  await addEvent(deps.db, app.id, "error", { message: (e as Error).message.slice(0, 500) });
}

/** Users whose run is due now (by run_frequency and their last run). Paused users are skipped. */
export async function studentsDueForRun(db: WorkerDeps["db"], now: Date): Promise<string[]> {
  const rows = (await db.execute(sql`
    select u.id, p.run_frequency, (select max(started_at) from runs r where r.user_id = u.id) as last_run,
      exists (select 1 from passes ps where ps.user_id = u.id and ps.starts_at <= ${now.toISOString()} and ps.ends_at > ${now.toISOString()} and ps.refunded_at is null) as paid
    from users u join preferences p on p.user_id = u.id
    where u.deleted_at is null and u.paused = false and u.role = 'student'`)) as unknown as Array<{ id: string; run_frequency: string; last_run: string | Date | null; paid: boolean }>;
  const hours: Record<string, number> = { daily: 24, every_other_day: 48, twice_weekly: 84, weekly: 168 };
  return rows.filter((r) => !r.last_run || now.getTime() - new Date(r.last_run).getTime() >= (r.paid ? hours[r.run_frequency] ?? 24 : hours.weekly!) * 3_600_000 - 15 * 60_000).map((r) => r.id);
}


const HOW_HEARD_RE = /how did you (hear|find|learn)|where did you (hear|find|learn)|referral source|how you heard/i;

function howHeardAnswer(fieldId: string, question: string, answer: string): DraftedAnswer & { fieldId: string } {
  return {
    fieldId, question, questionType: "short_factual", answer, fromBank: true,
    evidence: [{ fact: answer, source: "answer_bank" }], firmFacts: [],
    factCheck: { ok: true, unsupported: [], claims: [{ claim: answer, label: "supported", source: "answer_bank" }] },
    lint: { hard: [], soft: [] }, voiceMatch: 1, queueReason: null,
  };
}
