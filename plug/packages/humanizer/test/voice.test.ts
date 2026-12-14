import { describe, expect, it } from "vitest";
import { makeStudent } from "@plug/core";
import { buildVoiceProfile, learnFromEdits, lint, voiceMatch, STRICT_RULES } from "../src/index";

const ctx = makeStudent();
const casual = [
  "I didn't grow up around finance. My uncle's restaurant was the closest thing, and most of what I learned came from sitting at his counter with a calculator (and a lot of receipts). He'd ask me why the numbers looked off; usually it was napkins. I still think about that.",
  "Honestly the best summer I've had was the one where I learned Python. I wasn't good at it. I'd break something every night and fix it the next morning before work, which is a weird way to learn but it stuck.",
];
const formal = [
  "The Economics Department at the university offers a rigorous curriculum in quantitative methods. Students complete coursework in econometrics, microeconomic theory and macroeconomic policy before undertaking independent research under faculty supervision.",
  "My research examined the relationship between municipal bond issuance and regional employment outcomes. The analysis relied on publicly available datasets from the Federal Reserve and the Bureau of Labor Statistics.",
];

describe("buildVoiceProfile", () => {
  it("is deterministic and captures rhythm, punctuation, register and vocabulary", () => {
    const a = buildVoiceProfile({ samples: casual, interview: ctx.interview });
    const b = buildVoiceProfile({ samples: casual, interview: ctx.interview });
    expect(a).toEqual(b);
    expect(a.rhythm.meanSentenceLen).toBeGreaterThan(5);
    expect(a.punctuation.contractionRate).toBeGreaterThan(0.5);
    expect(a.punctuation.parenRate).toBeGreaterThan(0);
    expect(a.punctuation.semicolonRate).toBeGreaterThan(0);
    expect(a.vocabulary.spelling).toBe("american");
    expect(a.vocabulary.favoriteWords.length).toBeGreaterThan(0);
    expect(a.storyBank.map((s) => s.source)).toEqual(["interview.whyIndustry", "interview.ledSomething", "interview.proudOf"]);
    expect(a.exemplars).toHaveLength(3);
    for (const e of a.exemplars) expect(lint(e, {}).hard).toEqual([]);
    const f = buildVoiceProfile({ samples: formal, interview: {} });
    expect(f.register.formality).toBeGreaterThan(a.register.formality);
    expect(f.punctuation.contractionRate).toBeLessThan(a.punctuation.contractionRate);
  });

  it("strict preset adds the founder's rules; personal rules become never-words", () => {
    const p = buildVoiceProfile({ samples: casual, interview: {}, personalRules: ["never say passionate"], strict: true });
    expect(p.strict).toBe(true);
    for (const r of STRICT_RULES) expect(p.personalRules).toContain(r);
    expect(p.personalRules).toContain("never say passionate");
    expect(p.vocabulary.neverWords).toContain("passionate");
  });

  it("detects British spelling", () => {
    const p = buildVoiceProfile({ samples: ["I organised the colour run at my centre. We realised the programme needed more volunteers, so I recruited eight friends."], interview: {} });
    expect(p.vocabulary.spelling).toBe("british");
  });
});

describe("voiceMatch", () => {
  it("scores text in the student's style above text in a different style", () => {
    const p = buildVoiceProfile({ samples: casual, interview: ctx.interview });
    const mine = "I didn't know much about banks when I started. My uncle's books were the closest thing (a shoebox, mostly). I'd count receipts at his counter; it took forever.";
    const other = "The undersigned candidate possesses comprehensive experience in quantitative financial analysis and demonstrates exceptional proficiency in econometric methodologies applicable to institutional investment management.";
    const a = voiceMatch(mine, p);
    const b = voiceMatch(other, p);
    expect(a).toBeGreaterThan(b);
    expect(a).toBeGreaterThan(0.6);
    expect(a).toBeLessThanOrEqual(1);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(voiceMatch("", p)).toBe(0);
  });
});

describe("learnFromEdits", () => {
  const p = buildVoiceProfile({ samples: casual, interview: {} });
  it("turns a word removed three times into a personal rule", () => {
    const edits = [
      { before: "I am passionate about markets.", after: "I like markets." },
      { before: "I was passionate about the club.", after: "I cared about the club." },
      { before: "Passionate people do well here.", after: "Curious people do well here." },
    ];
    const next = learnFromEdits(p, edits);
    expect(next.personalRules).toContain('never say "passionate"');
    expect(next.vocabulary.neverWords).toContain("passionate");
    expect(lint("I am passionate about it.", { personalRules: next.personalRules }).hard.map((f) => f.rule)).toContain("personal_rule");
  });
  it("needs three occurrences", () => {
    const next = learnFromEdits(p, [{ before: "I am passionate.", after: "I care." }, { before: "So passionate.", after: "So keen." }]);
    expect(next.personalRules).not.toContain('never say "passionate"');
  });
  it("learns em dash removal and contractions", () => {
    const edits = Array.from({ length: 3 }, (_, i) => ({ before: `I am sure — mostly — about plan ${i}.`, after: `I'm sure about plan ${i}.` }));
    const next = learnFromEdits({ ...p, punctuation: { ...p.punctuation, contractionRate: 0.1 } }, edits);
    expect(next.personalRules).toContain("no em dashes");
    expect(next.punctuation.contractionRate).toBeGreaterThan(0.1);
  });
});
