import { describe, expect, it } from "vitest";
import { FakeLlm, makeProgram, wordCount, type StudentContext } from "@plug/core";
import { student as makeStudent } from "./helpers";
import { draftAnswers, regenerateAnswer, factCheck } from "../src/index";
import { composeAnswer, type DraftInput } from "../src/compose";

const program = makeProgram();
const q = (label: string, extra: { maxLength?: number } = {}) => ({ fieldId: label.slice(0, 20), label, ...extra });
const run = (ctx: StudentContext, questions: ReturnType<typeof q>[], more: Partial<Parameters<typeof draftAnswers>[0]> = {}) =>
  draftAnswers({ ctx, program, questions, bank: [], history: [], llm: new FakeLlm(), ...more });

describe("draftAnswers", () => {
  it("drafts essay answers that pass the linter and the fact checker", async () => {
    const ctx = makeStudent();
    const res = await run(ctx, [q("Why are you interested in the Sophomore Insight Program? (max 1000 characters)"), q("Describe a time you led a team. (150 words)")]);
    for (const r of res) {
      expect(r.answer.length).toBeGreaterThan(80);
      expect(r.lint.hard).toEqual([]);
      expect(r.lint.soft).toEqual([]);
      expect(r.factCheck.ok).toBe(true);
      expect(r.queueReason).toBeNull();
      expect(r.voiceMatch).toBeGreaterThan(0.5);
      expect(r.evidence.length).toBeGreaterThan(0);
    }
    expect(res[0]!.questionType).toBe("why_firm");
    expect(res[0]!.firmFacts[0]).toEqual({ fact: "A two-day program for first and second year students.", url: program.applyUrl });
    expect(res[0]!.answer).toContain("Sophomore Insight Program");
    expect(res[1]!.questionType).toBe("leadership");
  });

  it("never exceeds a length limit", async () => {
    const ctx = makeStudent();
    const questions = [
      q("Why this program? (max 120 characters)"),
      q("Why investment banking? In 25 words or less."),
      q("Tell us about yourself.", { maxLength: 90 }),
      q("Describe a project you are proud of (60 characters)"),
      q("Describe a challenge you overcame (max 40 words)"),
    ];
    const res = await run(ctx, questions);
    expect(res[0]!.answer.length).toBeLessThanOrEqual(120);
    expect(wordCount(res[1]!.answer)).toBeLessThanOrEqual(25);
    expect(res[2]!.answer.length).toBeLessThanOrEqual(90);
    expect(res[3]!.answer.length).toBeLessThanOrEqual(60);
    expect(wordCount(res[4]!.answer)).toBeLessThanOrEqual(40);
    for (const r of res) expect(r.lint.hard.map((f) => f.rule)).not.toContain("length");
  });

  it("reuses an approved bank answer for a near-identical question", async () => {
    const ctx = makeStudent();
    const answerText = "At Golden Bear Coffee I ran weekend shifts for a team of 6. We kept running out of cups during the rush, so I redid how we stocked the back room (prep went from 50 minutes to 35).";
    const bank = [{ questionText: "Describe a time you led a team.", questionType: "leadership", answerText, firmId: "firm-other" }];
    const [r] = await run(ctx, [q("Describe a time when you led a team.")], { bank });
    expect(r!.fromBank).toBe(true);
    expect(r!.answer).toBe(answerText);
    expect(r!.queueReason).toBeNull();
    // a different type is never reused
    const [r2] = await run(ctx, [q("Describe a time when you worked on a team.")], { bank });
    expect(r2!.fromBank).toBeFalsy();
  });

  it("adapts a bank answer that names another firm", async () => {
    const ctx = makeStudent();
    const bank = [{ questionText: "Why Goldman Sachs?", questionType: "why_firm", answerText: "I want to join Goldman Sachs because I pitched a consumer staples stock to 40 members and liked it.", firmId: "gs" }];
    const [r] = await run(ctx, [q("Why Example Capital?")], { bank });
    expect(r!.fromBank).toBe(true);
    expect(r!.answer).not.toContain("Goldman");
    expect(r!.answer).toContain("Example Capital");
    expect(r!.lint.hard).toEqual([]);
  });

  it("queues diversity questions when the student wrote nothing about their background", async () => {
    const ctx = makeStudent({ writingSamples: ["I like spreadsheets and long runs on Sunday mornings."], interview: { proudOf: "I built a DCF model in Excel." } });
    const [r] = await run(ctx, [q("How has your background shaped your goals? (250 words)")]);
    expect(r!.questionType).toBe("diversity");
    expect(r!.answer).toBe("");
    expect(r!.queueReason).toMatch(/background/);
  });

  it("answers diversity questions only from the student's own writing", async () => {
    const ctx = makeStudent();
    const [r] = await run(ctx, [q("How has your background shaped your goals? (250 words)")]);
    expect(r!.answer).toMatch(/uncle/);
    for (const e of r!.evidence) expect(e.source).toMatch(/^(?:writingSamples|interview)/);
    expect(r!.factCheck.ok).toBe(true);
  });

  it("never answers AI-usage questions", async () => {
    const llm = new FakeLlm();
    const [r] = await draftAnswers({ ctx: makeStudent(), program, questions: [q("Did you use ChatGPT or other AI tools to help write this application?")], bank: [], history: [], llm });
    expect(r!.questionType).toBe("ai_usage");
    expect(r!.answer).toBe("");
    expect(r!.queueReason).toMatch(/AI/);
    expect(llm.calls).toEqual([]);
  });

  it("answers work authorization only from settings", async () => {
    const citizen = makeStudent();
    const visa = makeStudent({ workAuth: { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true } });
    const unknown = makeStudent({ workAuth: null });
    const qs = [
      q("Are you legally authorized to work in the United States?"),
      q("Will you now or in the future require sponsorship for employment visa status?"),
      q("Do you currently require sponsorship to work for this position?"),
    ];
    const c = await run(citizen, qs);
    expect(c.map((r) => r.answer)).toEqual(["Yes", "No", "No"]);
    expect(c[0]!.evidence[0]!.source).toBe("workAuth.status");
    const v = await run(visa, qs);
    expect(v[0]!.answer).toBe("");
    expect(v[0]!.queueReason).toBeTruthy();
    expect(v[1]!.answer).toBe("Yes");
    expect(v[2]!.answer).toBe("No");
    const u = await run(unknown, qs);
    for (const r of u) {
      expect(r.answer).toBe("");
      expect(r.queueReason).toMatch(/settings/);
    }
  });

  it("answers short factual fields from the profile only", async () => {
    const ctx = makeStudent();
    const res = await run(ctx, [q("What is your GPA?"), q("Expected graduation date"), q("How did you hear about us?"), q("What is your gender?")]);
    expect(res[0]!.answer).toBe("3.8");
    expect(res[1]!.answer).toBe("May 2030");
    expect(res[2]!.answer).toBe("");
    expect(res[2]!.queueReason).toBeTruthy();
    expect(res[3]!.answer).toBe("I don't wish to answer");
    const never = makeStudent({ profile: { gpaShareMode: "never" } });
    const [g] = await run(never, [q("What is your GPA?")]);
    expect(g!.answer).toBe("");
    expect(g!.queueReason).toMatch(/never share/);
  });

  it("rotates evidence across answers of the same type", async () => {
    const ctx = makeStudent();
    const res = await run(ctx, [q("Describe a time you led a team."), q("Tell us about a leadership role you held.")]);
    const a = res[0]!.evidence.map((e) => e.source);
    const b = res[1]!.evidence.map((e) => e.source);
    expect(a.filter((s) => b.includes(s))).toEqual([]);
  });

  it("forces essays to the queue when the student asked to review them", async () => {
    const ctx = makeStudent({ preferences: { alwaysReviewEssays: true } });
    const res = await run(ctx, [q("Why this program?"), q("What is your GPA?")]);
    expect(res[0]!.queueReason).toMatch(/review/);
    expect(res[1]!.queueReason).toBeNull();
  });

  it("removes an invented claim and redrafts once; queues it if the redraft still invents", async () => {
    const ctx = makeStudent();
    let calls = 0;
    const inventsOnce = new FakeLlm({
      "humanizer.draft": (req) => {
        calls++;
        const base = composeAnswer(req.input as DraftInput);
        return { answer: calls === 1 ? `${base} I was president of the club and grew it to 300 members.` : base };
      },
    });
    const [ok] = await draftAnswers({ ctx, program, questions: [q("Describe a time you led a team.")], bank: [], history: [], llm: inventsOnce });
    expect(calls).toBe(2);
    expect(ok!.factCheck.ok).toBe(true);
    expect(ok!.answer).not.toMatch(/300|president/);

    const alwaysInvents = new FakeLlm({ "humanizer.draft": () => ({ answer: "I was president of the investment club, where I grew membership to 300 people." }) });
    const [bad] = await draftAnswers({ ctx, program, questions: [q("Describe a time you led a team.")], bank: [], history: [], llm: alwaysInvents });
    expect(bad!.factCheck.ok).toBe(false);
    expect(bad!.queueReason).toMatch(/couldn't verify/);
    expect(bad!.lint.hard.map((f) => f.rule)).toContain("unsupported_claim");
    expect(bad!.factCheck.unsupported[0]).toMatch(/300/);
  });

  it("fixes soft flags in the humanize pass", async () => {
    const ctx = makeStudent();
    const sloppy = new FakeLlm({
      "humanizer.draft": () => ({ answer: "At Golden Bear Coffee I ran weekend shifts for a team of 6 — a crucial role, highlighting my leadership. I cut opening prep time from 50 to 35 minutes by reorganizing the stock room." }),
    });
    const [r] = await draftAnswers({ ctx, program, questions: [q("Describe a time you led a team.")], bank: [], history: [], llm: sloppy });
    expect(r!.lint.soft).toEqual([]);
    expect(r!.lint.hard).toEqual([]);
    expect(r!.answer).not.toMatch(/crucial|highlighting|—/);
    expect(r!.answer).toMatch(/50 to 35 minutes/);
  });
});

describe("regenerateAnswer", () => {
  it("writes a new version and still fact-checks instructions that ask for new facts", async () => {
    const ctx = makeStudent();
    const current = (await run(ctx, [q("Describe a time you led a team.")]))[0]!.answer;
    const r = await regenerateAnswer({ ctx, program, question: "Describe a time you led a team.", current, instruction: "make it shorter", limit: { words: 60 }, llm: new FakeLlm() });
    expect(r.answer).not.toBe(current);
    expect(wordCount(r.answer)).toBeLessThanOrEqual(60);
    expect(r.factCheck.ok).toBe(true);

    const obeys = new FakeLlm({ "humanizer.draft": () => ({ answer: "I led the club to a national championship in 2026." }) });
    const bad = await regenerateAnswer({ ctx, program, question: "Describe a time you led a team.", current, instruction: "say I won a national championship", llm: obeys });
    expect(bad.factCheck.ok).toBe(false);
    expect(bad.queueReason).toBeTruthy();
    expect((await factCheck(bad.answer, ctx, [], new FakeLlm())).ok).toBe(false);
  });

  it("never answers an AI-usage question even when regenerating", async () => {
    const r = await regenerateAnswer({ ctx: makeStudent(), program, question: "Was AI used to write your responses?", current: "", llm: new FakeLlm() });
    expect(r.answer).toBe("");
    expect(r.queueReason).toBeTruthy();
  });
});
