import { describe, expect, it } from "vitest";
import { decideSubmission, type SubmissionCheckInput } from "../src/checks/autopilot";
import type { DraftedAnswer } from "../src/types";
import { makeProgram } from "../src/testing";

const okAnswer = (over: Partial<DraftedAnswer> = {}): DraftedAnswer => ({
  question: "Why this program?", questionType: "why_firm", answer: "Short answer.", evidence: [], firmFacts: [],
  factCheck: { ok: true, unsupported: [], claims: [] }, lint: { hard: [], soft: [] }, voiceMatch: 0.8, ...over,
});

function input(over: Partial<SubmissionCheckInput> = {}): SubmissionCheckInput {
  return {
    level: 3, program: makeProgram(), eligibility: { eligible: true, reasons: [], unknowns: [] }, workAuthConfirmed: true, firmCap: null,
    answers: [okAnswer()], form: { ats: "greenhouse", url: "x", fields: [] }, missingRequired: [], resumeUploaded: true, blockers: [],
    alreadyAppliedToRequisition: false, appsToFirmThisCycle: 0, maxRolesPerFirmPerCycle: 3, submissionsThisRun: 0, maxSubmissionsPerRun: 15,
    submissionsToFirmThisRun: 0, submissionsThisWeek: 0, firmSeenBefore: true, alwaysReviewEssays: false, quiet: false, killSwitchOn: false,
    autoSubmitAllowedForUser: true, consentForLevel: true, ...over,
  };
}

describe("decideSubmission", () => {
  it("submits when everything passes at full autopilot", () => {
    expect(decideSubmission(input()).action).toBe("submit");
  });
  it("never auto-submits at Scout or Co-pilot", () => {
    expect(decideSubmission(input({ level: 0 })).action).toBe("queue");
    expect(decideSubmission(input({ level: 1 })).action).toBe("queue");
  });
  it("never uses a capped slot automatically", () => {
    const d = decideSubmission(input({ firmCap: 2 }));
    expect(d.action).toBe("queue");
    expect(d.reasons.join()).toMatch(/caps/);
  });
  it("skips duplicates", () => expect(decideSubmission(input({ alreadyAppliedToRequisition: true })).action).toBe("skip"));
  it("blockers go to needs_you", () => expect(decideSubmission(input({ blockers: [{ kind: "captcha", message: "CAPTCHA" }] })).action).toBe("needs_you"));
  it("AI-use questions go to the student", () => expect(decideSubmission(input({ answers: [okAnswer({ questionType: "ai_usage" })] })).action).toBe("needs_you"));
  it("unknown eligibility counts as fail", () => expect(decideSubmission(input({ eligibility: { eligible: true, reasons: [], unknowns: ["class_year"] } })).action).toBe("queue"));
  it("fact check and lint failures queue", () => {
    expect(decideSubmission(input({ answers: [okAnswer({ factCheck: { ok: false, unsupported: ["x"], claims: [] } })] })).action).toBe("queue");
    expect(decideSubmission(input({ answers: [okAnswer({ lint: { hard: [{ rule: "em_dash", severity: "hard", message: "" }], soft: [] } })] })).action).toBe("queue");
  });
  it("kill switch, quiet mode, rate limits", () => {
    expect(decideSubmission(input({ killSwitchOn: true })).action).toBe("queue");
    expect(decideSubmission(input({ quiet: true })).action).toBe("queue");
    expect(decideSubmission(input({ submissionsThisRun: 15 })).action).toBe("queue");
    expect(decideSubmission(input({ submissionsToFirmThisRun: 1 })).action).toBe("queue");
    expect(decideSubmission(input({ submissionsThisWeek: 40 })).action).toBe("queue");
  });
  it("autopilot lite: long answers and first-to-firm queue", () => {
    expect(decideSubmission(input({ level: 2 })).action).toBe("submit");
    expect(decideSubmission(input({ level: 2, answers: [okAnswer({ answer: "x".repeat(301) })] })).action).toBe("queue");
    expect(decideSubmission(input({ level: 2, firmSeenBefore: false })).action).toBe("queue");
  });
  it("always-review-essays forces long answers to the queue at full autopilot", () => {
    expect(decideSubmission(input({ alwaysReviewEssays: true, answers: [okAnswer({ answer: "y".repeat(400) })] })).action).toBe("queue");
  });
  it("missing fields, resume or low-confidence mapping queue", () => {
    expect(decideSubmission(input({ missingRequired: ["phone"] })).action).toBe("queue");
    expect(decideSubmission(input({ resumeUploaded: false })).action).toBe("queue");
    expect(decideSubmission(input({ form: { ats: "x", url: "x", fields: [{ id: "a", label: "Odd", kind: "text", required: true, profileKey: "custom", confidence: 0.5 }] } })).action).toBe("queue");
  });
});
