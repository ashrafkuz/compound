import type { Blocker, FormSchema } from "../ats";
import type { DraftedAnswer, Program } from "../types";
import type { HardFilterResult } from "../matching/filters";
import { LIMITS } from "../config/limits";

export type AutopilotLevel = 0 | 1 | 2 | 3;

export const AUTOPILOT_LEVELS: Array<{ level: AutopilotLevel; name: string; summary: string; consent: string }> = [
  { level: 0, name: "Scout", summary: "Finds and matches only. You get the digest and the tracker. No drafting.", consent: "At Scout, Plug finds programs and tells you about them. It doesn't write or send anything." },
  { level: 1, name: "Co-pilot", summary: "Drafts and fills every application, then waits for your tap before sending.", consent: "At Co-pilot, Plug drafts and fills applications for you. Nothing is sent until you tap Send." },
  { level: 2, name: "Autopilot lite", summary: "Sends short applications on its own. Anything with an answer over 300 characters, or a firm with an application cap, waits for you.", consent: "At Autopilot lite, Plug will submit applications for you without asking first when they have no written answer over 300 characters. You'll see the first one to each new firm before Plug sends more. Capped firms, portals that need an account, and anything flagged always wait for you." },
  { level: 3, name: "Full autopilot", summary: "Sends every application that passes every check, essays included.", consent: "At Full autopilot, Plug will submit applications for you without asking first, essays included, as long as every check passes. Capped firms, portals that need an account, anything that asks about AI use, and anything the fact checker or style checker flags always wait for you." },
];

export const CONSENT_VERSION = "2026-12-14.1";

export interface SubmissionCheckInput {
  level: AutopilotLevel;
  program: Program;
  eligibility: HardFilterResult;
  workAuthConfirmed: boolean;
  /** Per-cycle cap for this firm, if any (firm_rules). */
  firmCap: number | null;
  answers: DraftedAnswer[];
  form: FormSchema;
  /** Field ids with no value in the fill plan. */
  missingRequired: string[];
  resumeUploaded: boolean;
  blockers: Blocker[];
  alreadyAppliedToRequisition: boolean;
  appsToFirmThisCycle: number;
  maxRolesPerFirmPerCycle: number;
  submissionsThisRun: number;
  maxSubmissionsPerRun: number;
  submissionsToFirmThisRun: number;
  submissionsThisWeek: number;
  /** Has the student seen (approved) at least one application to this firm before? */
  firmSeenBefore: boolean;
  alwaysReviewEssays: boolean;
  quiet: boolean;
  killSwitchOn: boolean;
  autoSubmitAllowedForUser: boolean;
  consentForLevel: boolean;
}

export interface SubmissionDecision {
  action: "submit" | "queue" | "needs_you" | "skip";
  reasons: string[];
}

const ESSAY_CHARS = LIMITS.autopilotLiteMaxFreeTextChars;

/** Spec: "no free-text questions longer than 300 characters". A custom field allowing more than 300, or an answer over 300, counts. */
function hasLongFreeText(form: FormSchema, answers: DraftedAnswer[]): boolean {
  const longField = form.fields.some((f) => f.profileKey === "custom" && f.kind === "textarea" && (f.maxLength ?? Infinity) > ESSAY_CHARS);
  const longAnswer = answers.some((a) => a.questionType !== "short_factual" && a.answer.length > ESSAY_CHARS);
  return longField || longAnswer;
}

/**
 * The product spec's section 5 and 6, as one pure function. "submit" only if every check passes and
 * the autopilot level allows it. Duplicate requisitions are skipped outright.
 */
export function decideSubmission(i: SubmissionCheckInput): SubmissionDecision {
  const reasons: string[] = [];

  if (i.alreadyAppliedToRequisition) return { action: "skip", reasons: ["duplicate: already applied to this requisition"] };
  if (i.blockers.length) return { action: "needs_you", reasons: i.blockers.map((b) => `${b.kind}: ${b.message}`) };
  if (i.answers.some((a) => a.questionType === "ai_usage")) return { action: "needs_you", reasons: ["asks whether AI was used; only you can answer that"] };

  if (i.level < 2) reasons.push(i.level === 0 ? "scout: Plug doesn't send at this level" : "co-pilot: waiting for your tap");
  if (!i.consentForLevel) reasons.push("autopilot consent not recorded for this level");
  if (!i.autoSubmitAllowedForUser) reasons.push("auto-submit not enabled for this account yet");
  if (i.killSwitchOn) reasons.push("auto-submit paused by a kill switch");
  if (i.quiet) reasons.push("quiet mode is on");

  // 1. Eligibility (unknown counts as fail)
  if (!i.eligibility.eligible) reasons.push(`not eligible: ${i.eligibility.reasons.join(", ")}`);
  if (i.eligibility.unknowns.length) reasons.push(`couldn't confirm: ${i.eligibility.unknowns.join(", ")}`);
  if (!i.workAuthConfirmed) reasons.push("work authorization not confirmed");

  // 2. Cap guard
  if (i.firmCap !== null) reasons.push(`firm caps applications at ${i.firmCap} per cycle; you pick which`);

  // 3 + 4. Fact check and lint
  for (const a of i.answers) {
    if (!a.factCheck.ok) reasons.push(`unsupported claim in "${a.question.slice(0, 60)}"`);
    if (a.lint.hard.length) reasons.push(`style check flagged "${a.question.slice(0, 60)}": ${a.lint.hard.map((f) => f.rule).join(", ")}`);
    if (a.queueReason) reasons.push(a.queueReason);
  }

  // 5. Form completeness
  if (i.missingRequired.length) reasons.push(`required fields missing: ${i.missingRequired.join(", ")}`);
  if (!i.resumeUploaded) reasons.push("resume not uploaded");
  const lowConfidence = i.form.fields.filter((f) => f.required && f.confidence < LIMITS.formReaderConfidenceThreshold);
  if (lowConfidence.length) reasons.push(`unsure how to fill: ${lowConfidence.map((f) => f.label).join(", ")}`);

  // 6. Duplicate guard (roles per firm)
  if (i.appsToFirmThisCycle >= i.maxRolesPerFirmPerCycle) reasons.push(`already ${i.appsToFirmThisCycle} applications to this firm this cycle`);

  // 7. Rate limits
  if (i.submissionsThisRun >= Math.min(i.maxSubmissionsPerRun, LIMITS.perStudent.submissionsPerRun)) reasons.push("run submission limit reached");
  if (i.submissionsToFirmThisRun >= LIMITS.perStudent.submissionsPerFirmPerRun) reasons.push("one per firm per run");
  if (i.submissionsThisWeek >= LIMITS.perStudent.submissionsPerWeek) reasons.push("weekly submission limit reached");

  // Level-specific rules
  const hasEssay = hasLongFreeText(i.form, i.answers);
  if (i.level === 2) {
    if (hasEssay) reasons.push("autopilot lite: has a written answer over 300 characters");
    if (!i.firmSeenBefore) reasons.push("autopilot lite: first application to this firm, so you see one first");
  }
  if (i.alwaysReviewEssays && hasEssay) reasons.push("you asked to review essay answers");

  return reasons.length ? { action: "queue", reasons } : { action: "submit", reasons: [] };
}
