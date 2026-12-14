import { describe, expect, it } from "vitest";
import { FakeLlm } from "@plug/core";
import { runEval } from "../scripts/eval";

describe("humanizer eval (40 questions x 5 synthetic students, fake LLM)", () => {
  it("meets the pass bar: 0 hard flags, 0 unsupported claims, soft <= 1 per answer", async () => {
    const { summary, rows } = await runEval({ llm: new FakeLlm() });
    expect(summary.answers).toBe(200);
    expect(summary.students).toBe(5);
    expect(summary.questions).toBe(40);
    expect(summary.hardFlags).toBe(0);
    expect(summary.unsupportedClaims).toBe(0);
    expect(summary.avgSoftFlags).toBeLessThanOrEqual(1);
    expect(summary.pass).toBe(true);
    // AI-usage questions are never answered; work authorization never comes from anywhere but settings
    for (const r of rows.filter((r) => r.questionType === "ai_usage")) expect(r.answer).toBe("");
    for (const r of rows.filter((r) => r.student === "sam" && /^q2[78]$/.test(r.questionId))) expect(r.answer).toBe("");
    expect(summary.drafted).toBeGreaterThan(100);
    expect(summary.avgVoiceMatch).toBeGreaterThan(0.6);
    // the template drafter varies wording enough that few answers queue for style
    expect(summary.queued).toBeLessThan(45);
    expect(summary.softByRule.sameness ?? 0).toBeLessThan(20);
  }, 180_000);
});
