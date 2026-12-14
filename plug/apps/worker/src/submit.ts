import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { LIMITS, log, sha256, type Confirmation, type FillPlan } from "@plug/core";
import { audit, killSwitchOn, loadProgram, schema as s, type Tx } from "@plug/db";
import { addEvent, AI_USAGE_REASON, effectiveLevel, entitlements, needsYouReason, portalName, submissionFacts } from "./checks";
import { withDefaults, type BrowserSession, type PartialDeps, type WorkerDeps } from "./deps";
import { SUBMITTED_STATUSES } from "./fit";
import { boardKeyFor, reserveBoardSlot, withSessionLease } from "./limiter";
import { saveScreenshots } from "./media";

export interface SubmitOptions {
  /** "student" = they tapped Send (skips the autopilot-level checks, never the hard rules). */
  approvedBy?: "student" | "autopilot";
  /** A capped firm (firm_rules) needs the student's explicit confirmation to use a slot. */
  confirmCap?: boolean;
}

export type SubmitStatus = "submitted" | "already_submitted" | "duplicate" | "queued" | "needs_you" | "failed";
export interface SubmitOutcome { status: SubmitStatus; reasons: string[]; confirmation?: Confirmation | null }

const DONE = new Set<string>(SUBMITTED_STATUSES);

/**
 * Submit one application. Inside one transaction: advisory lock on (user, requisition), re-check that
 * nothing else was submitted for the requisition, re-check every hard rule, wait for the board's spacing
 * slot, re-open and re-fill from the stored fill plan, re-check kill switches right before the click,
 * assertSubmitAllowed, submit, capture the confirmation, and log it all with screenshots.
 */
export async function submitApplication(applicationId: string, partial: PartialDeps, opts: SubmitOptions = {}): Promise<SubmitOutcome> {
  const deps = withDefaults(partial);
  const approvedBy = opts.approvedBy ?? "autopilot";
  const [pre] = await deps.db.select().from(s.applications).where(eq(s.applications.id, applicationId));
  if (!pre) throw new Error(`no application ${applicationId}`);
  if (DONE.has(pre.status)) return { status: "already_submitted", reasons: [] };
  const program = await loadProgram(deps.db, pre.programId);
  if (!program) throw new Error(`no program for application ${applicationId}`);
  const { domain, boardKey } = boardKeyFor(program.applyUrl);

  return withSessionLease(deps, domain, () => deps.db.transaction((tx) => submitInTx(tx, deps, applicationId, program, boardKey, approvedBy, opts)));
}

async function block(tx: Tx, deps: WorkerDeps, appId: string, status: "queued" | "needs_you" | "skipped", reasons: string[], actor: string): Promise<SubmitOutcome> {
  await tx.update(s.applications).set({
    status, queueReasons: reasons, updatedAt: deps.now().toISOString(), ...(status === "needs_you" ? { needsYouReason: reasons[0] ?? null } : {}),
  }).where(eq(s.applications.id, appId));
  await addEvent(tx, appId, "submit_blocked", { status, reasons });
  await audit(tx, actor, "application.submit_blocked", appId, { reasons });
  return { status: status === "skipped" ? "duplicate" : status, reasons };
}

async function submitInTx(
  tx: Tx, deps: WorkerDeps, appId: string, program: NonNullable<Awaited<ReturnType<typeof loadProgram>>>, boardKey: string,
  approvedBy: "student" | "autopilot", opts: SubmitOptions,
): Promise<SubmitOutcome> {
  const [app0] = await tx.select().from(s.applications).where(eq(s.applications.id, appId));
  const userId = app0!.userId;
  const reqKey = app0!.requisitionKey ?? `${program.firmId}:${program.requisitionId ?? program.id}`;
  const actor = approvedBy === "student" ? `user:${userId}` : `autopilot:${deps.workerId}`;

  // 1. Serialize everything for this student and requisition, then re-read under the lock.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId} || ':' || ${reqKey}))`);
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, appId)).for("update");
  if (!app || DONE.has(app.status)) return { status: "already_submitted", reasons: [] };

  // 2. Duplicate guard: never twice to the same requisition.
  const other = await tx.select({ id: s.applications.id }).from(s.applications).where(and(
    eq(s.applications.userId, userId), eq(s.applications.requisitionKey, reqKey), ne(s.applications.id, appId), inArray(s.applications.status, [...SUBMITTED_STATUSES]),
  ));
  if (other.length) return block(tx, deps, appId, "skipped", ["duplicate: already applied to this requisition"], actor);

  // 3. Hard rules, read fresh. The real-submission guard goes first so a
  // non-allowed URL is refused whatever else is true about the application.
  try {
    deps.ats.assertSubmitAllowed(program.applyUrl);
  } catch (e) {
    await tx.update(s.applications).set({ status: "failed", queueReasons: [(e as Error).message.slice(0, 200)], updatedAt: deps.now().toISOString() }).where(eq(s.applications.id, appId));
    return { status: "failed", reasons: [(e as Error).message] };
  }
  const now = deps.now();
  const [pref] = await tx.select().from(s.preferences).where(eq(s.preferences.userId, userId));
  const { plan } = await entitlements(tx, userId, now);
  const level = effectiveLevel(pref?.autopilotLevel ?? 1, plan);
  const atsType = deps.ats.detectAts(program.applyUrl) !== "other" ? deps.ats.detectAts(program.applyUrl) : program.atsType;
  const facts = await submissionFacts(tx, { userId, applicationId: appId, firmId: program.firmId, requisitionKey: reqKey, cycle: app.cycle, ats: atsType, level, now });
  const answers = await tx.select().from(s.applicationAnswers).where(eq(s.applicationAnswers.applicationId, appId));

  if (answers.some((a) => a.questionType === "ai_usage" && !a.edited)) return block(tx, deps, appId, "needs_you", [AI_USAGE_REASON], actor);
  const reasons: string[] = [];
  if (!app.fillPlan) reasons.push("nothing filled yet");
  if (!facts.workAuthConfirmed) reasons.push("work authorization not confirmed");
  if (facts.killSwitchOn) reasons.push(`auto-submit paused by a kill switch (${facts.killScope})`);
  if (facts.submissionsThisWeek >= LIMITS.perStudent.submissionsPerWeek) reasons.push("weekly submission limit reached");
  if (facts.appsToFirmThisCycle >= facts.maxRolesPerFirmPerCycle && approvedBy === "autopilot") reasons.push(`already ${facts.appsToFirmThisCycle} applications to this firm this cycle`);
  if (facts.firmCap !== null) {
    if (approvedBy === "autopilot") reasons.push(`firm caps applications at ${facts.firmCap} per cycle; you pick which`);
    else if (!opts.confirmCap) reasons.push(`${program.firmName} caps applications at ${facts.firmCap} per cycle. Confirm to use a slot on this one.`);
    else if (facts.appsToFirmThisCycle >= facts.firmCap) reasons.push(`you've used all ${facts.firmCap} applications to ${program.firmName} this cycle`);
  }
  if (approvedBy === "autopilot") {
    if (level < 2) reasons.push("your autopilot level waits for your tap");
    if (!facts.consentForLevel) reasons.push("autopilot consent not recorded for this level");
    if (!facts.autoSubmitAllowedForUser) reasons.push("auto-submit not enabled for this account yet");
    if (facts.quiet) reasons.push("quiet mode is on");
    for (const a of answers) {
      const fc = a.factCheck as { ok?: boolean } | null;
      const lint = a.lint as { hard?: unknown[] } | null;
      if (fc && fc.ok === false) reasons.push(`unsupported claim in "${a.question.slice(0, 60)}"`);
      if (lint?.hard?.length) reasons.push(`style check flagged "${a.question.slice(0, 60)}"`);
    }
  }
  if (reasons.length) return block(tx, deps, appId, "queued", reasons, actor);

  // 4. Per-board spacing (>= 20 s between submissions to the same board).
  const wait = await reserveBoardSlot(deps.db, boardKey, now);
  if (wait > 0) await deps.sleep(wait);

  // 5. Re-open, re-fill from the stored plan, screenshot.
  const adapter = deps.ats.getAdapter(atsType);
  if (!adapter) return block(tx, deps, appId, "needs_you", ["Plug can't fill this portal yet."], actor);
  let session: BrowserSession | null = null;
  try {
    session = await deps.browser.open();
    await adapter.open(session, program.applyUrl);
    const blockers = await adapter.blockers(session);
    if (blockers.length) return block(tx, deps, appId, "needs_you", [needsYouReason(blockers[0]!, portalName(atsType))], actor);
    const fill = await adapter.fill(session, app.fillPlan as FillPlan);
    if (fill.missingRequired.length) return block(tx, deps, appId, "queued", [`required fields missing: ${fill.missingRequired.join(", ")}`], actor);
    const before = await saveScreenshots(deps, userId, appId, await adapter.screenshot(session));
    await addEvent(tx, appId, "refilled", { screenshots: before, filled: fill.filled.length }, before[0] ?? null);

    // 6. Kill switches, immediately before the click.
    const ks = await killSwitchOn(tx, { ats: atsType, firmId: program.firmId, userId });
    if (ks.on) return block(tx, deps, appId, "queued", [`auto-submit paused by a kill switch (${ks.scope})`], actor);
    deps.ats.assertSubmitAllowed(program.applyUrl);

    await tx.update(s.applications).set({ status: "submitting", updatedAt: deps.now().toISOString() }).where(eq(s.applications.id, appId));
    const result = await adapter.submit(session);
    if (!result.ok) {
      await tx.update(s.applications).set({ status: "failed", queueReasons: [result.error ?? "submit failed"], updatedAt: deps.now().toISOString() }).where(eq(s.applications.id, appId));
      await addEvent(tx, appId, "submit_failed", { error: result.error ?? null });
      await audit(tx, actor, "application.submit_failed", appId, { error: result.error ?? null });
      return { status: "failed", reasons: [result.error ?? "submit failed"] };
    }
    const confirmation = await adapter.readConfirmation(session);
    const after = await saveScreenshots(deps, userId, appId, await adapter.screenshot(session));
    const at = deps.now().toISOString();
    await tx.update(s.applications).set({
      status: "submitted", submittedAt: at, confirmation, autopilotLevelUsed: approvedBy === "student" ? app.autopilotLevelUsed ?? level : level,
      capSlot: facts.firmCap !== null, queueReasons: [], needsYouReason: null, updatedAt: at,
    }).where(eq(s.applications.id, appId));
    await tx.execute(sql`update applications set approved_by = ${approvedBy} where id = ${appId}`);
    await addEvent(tx, appId, "submitted", { approvedBy, level, screenshots: [...before, ...after], recordingUrl: session.recordingUrl ?? null }, after[0] ?? before[0] ?? null);
    if (confirmation) await addEvent(tx, appId, "confirmation", { ...confirmation });

    // Sent answers go to the answer bank for reuse.
    for (const a of answers) {
      await tx.insert(s.answerBank).values({
        userId, questionText: a.question, questionHash: sha256(a.question.toLowerCase().replace(/\s+/g, " ").trim()), questionType: a.questionType,
        answerText: a.answer, firmId: program.firmId, source: a.edited ? "edited" : "drafted",
      });
    }
    await audit(tx, actor, "application.submit", appId, {
      userId, programId: program.id, firm: program.firmName, approvedBy, level, at, screenshots: [...before, ...after],
      answers: answers.map((a) => ({ question: a.question, answer: a.answer })), confirmation,
    });
    return { status: "submitted", reasons: [], confirmation };
  } catch (e) {
    log.error("submit failed", { applicationId: appId, error: (e as Error).message });
    await tx.update(s.applications).set({ status: "failed", queueReasons: [(e as Error).message.slice(0, 200)], updatedAt: deps.now().toISOString() }).where(eq(s.applications.id, appId));
    await addEvent(tx, appId, "submit_failed", { error: (e as Error).message.slice(0, 500) });
    await audit(tx, actor, "application.submit_failed", appId, { error: (e as Error).message.slice(0, 500) });
    return { status: "failed", reasons: [(e as Error).message] };
  } finally {
    if (session) await session.close().catch(() => {});
  }
}
