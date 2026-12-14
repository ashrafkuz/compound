import { describe, expect, it } from "vitest";
import { makeStudent } from "@plug/core";
import { selectEvidence, type HistoryItem } from "../src/index";

const ctx = makeStudent({
  resume: {
    ...makeStudent().resume!,
    leadership: [
      { org: "Berkeley Investment Club (synthetic)", title: "Analyst", start: "2026-09", bullets: ["Pitched a consumer staples stock to 40 members", "Built a DCF model in Excel"] },
      { org: "Cal Running Club (synthetic)", title: "Treasurer", start: "2026-09", bullets: ["Ran a budget of $3,000 for 60 members"] },
    ],
  },
});

describe("selectEvidence", () => {
  it("picks 1 to 3 facts with source pointers into the records", () => {
    const ev = selectEvidence(ctx, "leadership", "Describe a time you led a team.", []);
    expect(ev.length).toBeGreaterThanOrEqual(1);
    expect(ev.length).toBeLessThanOrEqual(3);
    for (const e of ev) expect(e.source).toMatch(/^(?:resume\.(?:experience|leadership)\[\d+\]\.bullets\[\d+\]|resume\.awards\[\d+\]|interview\.\w+|profile\.majors\[0\]|resume\.skills)$/);
    expect(ev.map((e) => e.source)).toContain("interview.ledSomething");
  });

  it("rotates away from facts used in the last 5 answers of the same type", () => {
    const first = selectEvidence(ctx, "leadership", "Describe a time you led a team.", []);
    const history: HistoryItem[] = [{ questionType: "leadership", answer: "x", evidenceSources: first.map((e) => e.source) }];
    const second = selectEvidence(ctx, "leadership", "Describe a time you led a team.", history);
    for (const e of second) expect(first.map((f) => f.source)).not.toContain(e.source);
  });

  it("only looks back 5 answers of that type", () => {
    const first = selectEvidence(ctx, "leadership", "Describe a time you led a team.", []);
    const old: HistoryItem = { questionType: "leadership", answer: "x", evidenceSources: first.map((e) => e.source) };
    const filler: HistoryItem[] = Array.from({ length: 5 }, () => ({ questionType: "leadership", answer: "y", evidenceSources: ["resume.awards[0]"] }));
    const again = selectEvidence(ctx, "leadership", "Describe a time you led a team.", [old, ...filler]);
    expect(again[0]!.source).toBe(first[0]!.source);
  });

  it("is deterministic", () => {
    expect(selectEvidence(ctx, "project", "Tell us about a project.", [])).toEqual(selectEvidence(ctx, "project", "Tell us about a project.", []));
  });

  it("diversity uses only the student's own writing about their background", () => {
    const ev = selectEvidence(ctx, "diversity", "How has your background shaped you?", []);
    expect(ev.length).toBeGreaterThan(0);
    for (const e of ev) expect(e.source).toMatch(/^(?:writingSamples|interview)/);
    const none = makeStudent({ writingSamples: ["I like spreadsheets and long runs."], interview: { proudOf: "I built a DCF model." } });
    expect(selectEvidence(none, "diversity", "How has your background shaped you?", [])).toEqual([]);
  });
});
