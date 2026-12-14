import { describe, expect, it } from "vitest";
import { lint, parsePersonalRule, scanTells } from "../src/index";

const CLEAN = `I read the posting for the Sophomore Insight Program twice. The line about first and second year students sitting with a deal team is what got me (I had no idea a two-day program would include that).

At Golden Bear Coffee I ran weekend shifts for a team of 6. We kept running out of cups during the rush, so I redid how we stocked the back room; opening prep went from 50 minutes to 35.

I want to see how a bank prices a deal. That's the part I can't learn from a textbook.`;

const kinds = (t: string) => scanTells(t).flags.map((f) => f.kind);
const rules = (r: { hard: Array<{ rule: string }>; soft: Array<{ rule: string }> }) => ({ hard: r.hard.map((f) => f.rule), soft: r.soft.map((f) => f.rule) });

describe("scanTells (port of check_tells.py)", () => {
  const cases: Array<[string, string, string]> = [
    ["AI vocabulary", "I want to delve into markets.", "AI vocabulary: 'delve'"],
    ["AI vocabulary multiword", "This aligns with my goals.", "AI vocabulary: 'aligns with'"],
    ["mid-2026 words are flagged for judgment", "The challenge is what matters, and it is practical.", "AI vocabulary: 'challenge'"],
    ["key adjective", "It was a key takeaway.", "AI vocabulary: 'key' (adjective)"],
    ["abstract landscape", "The competitive landscape shifted.", "AI vocabulary: 'landscape' (abstract)"],
    ["significance", "The club serves as a hub.", "significance/legacy inflation"],
    ["notability", "It was featured in the Daily Cal.", "notability / media name-dropping"],
    ["promotional", "The firm is renowned.", "promotional tone"],
    ["vague association", "He was associated with the club.", "vague association"],
    ["weasel", "Experts argue that it works.", "weasel attribution"],
    ["challenges formula", "The future looks bright for us.", "challenges/future formula"],
    ["copula", "The term refers to a bank.", "copula avoidance"],
    ["negative parallelism", "We chose speed rather than polish.", "negative parallelism"],
    ["chatbot residue", "I hope this helps with the question.", "chatbot residue"],
    ["source hedging", "Based on available information, it grew.", "source-hedging disclaimer"],
    ["summary closer", "In conclusion, I like it.", "didactic disclaimer / summary closer"],
    ["customer service", "I am writing to apply.", "customer-service register"],
    ["placeholder", "I love [Company] a lot.", "placeholder"],
    ["trailing -ing", "We raised $400, highlighting our reach.", "trailing -ing analysis"],
    ["triad", "I bring grit, focus, and humor.", "possible triad (rule of three)"],
    ["em dash", "I learned a lot — mostly patience.", "EM DASH (banned)"],
    ["spaced hyphen", "We tried again - and it worked.", "EM DASH (banned)"],
    ["curly quotes", "She said “yes” to it.", "curly quotes/apostrophes"],
    ["bold label bullet", "- **Leadership:** led a team", "bold-label bullet"],
    ["emoji", "Launch day 🚀 was fun", "emoji"],
    ["title case heading", "# My Experience In Finance Work", "Title Case heading"],
    ["heavy bold", "This **has** a **lot** of bold.", "heavy bold"],
    ["three bullets", "- one\n- two\n- three", "list of exactly three bullets (possible triad)"],
  ];
  it.each(cases)("%s", (_name, text, kind) => {
    expect(kinds(text)).toContain(kind);
  });

  it("rhythm: uniform sentence length", () => {
    const t = Array.from({ length: 6 }, (_, i) => `The club met on day ${i} in the main building after class.`).join(" ");
    expect(kinds(t)).toContain("uniform sentence length (vary it)");
  });
  it("rhythm: stacked short punchy lines", () => {
    expect(kinds("I failed. Then I tried again. The shop was busy every weekend and we kept running out of cups during the rush hour. So I fixed it after a long week. Customers noticed the change within days.")).toContain("stacked short punchy lines");
  });
  it("rhythm: punctuation variety", () => {
    const t = "I joined the club early. It met on Tuesdays. Each week someone pitched a stock to everyone in the room after dinner. I pitched once. The group asked about my growth numbers and the margins I assumed for next year. I rebuilt the model. The club voted to buy the stock the following Tuesday after a long debate. I learned a lot that week.";
    expect(kinds(t)).toContain("punctuation is only commas and periods (vary it)");
  });
  it("a clean text has no flags", () => {
    expect(scanTells(CLEAN).flags).toEqual([]);
  });
});

describe("lint severities", () => {
  it("clean text passes with no flags", () => {
    expect(lint(CLEAN, { limit: { chars: 1000 }, firmName: "Example Capital", programTitle: "Sophomore Insight Program" })).toEqual({ hard: [], soft: [] });
  });

  it("over the limit is hard (chars and words)", () => {
    expect(rules(lint(CLEAN, { limit: { chars: 100 } })).hard).toContain("length");
    expect(rules(lint(CLEAN, { limit: { words: 20 } })).hard).toContain("length");
    expect(rules(lint(CLEAN, { limit: { words: 200 } })).hard).not.toContain("length");
  });

  it("placeholders are hard", () => {
    expect(rules(lint("I want to join [Company] next summer.", {})).hard).toContain("placeholder");
    expect(rules(lint("I want to join the team. TODO add a fact.", {})).hard).toContain("placeholder");
    expect(rules(lint("Thanks, [Your Name]", {})).hard).toContain("placeholder");
  });

  it("chatbot residue is hard", () => {
    expect(rules(lint("Certainly! I'd be a great fit.", {})).hard).toContain("chatbot_residue");
    expect(rules(lint("As an AI, I can't say.", {})).hard).toContain("chatbot_residue");
    expect(rules(lint("I hope this helps.", {})).hard).toContain("chatbot_residue");
  });

  it("a different firm name is hard", () => {
    const r = lint("I want to join Goldman Sachs because of the deal team.", { firmName: "Morgan Stanley" });
    expect(r.hard.map((f) => f.rule)).toContain("wrong_firm");
    expect(lint("I want to join Morgan Stanley this summer.", { firmName: "Morgan Stanley" }).hard).toEqual([]);
    // a firm the student actually worked at is fine when it is in their records
    expect(lint("I interned at Deloitte last summer.", { firmName: "Morgan Stanley", allowedText: "Deloitte, Tax Intern" }).hard).toEqual([]);
    expect(rules(lint("Northgate Capital has the best desk.", { firmName: "Example Capital" })).hard).toContain("wrong_firm");
  });

  it("a misnamed program is hard", () => {
    const opts = { firmName: "Example Capital", programTitle: "Sophomore Insight Program" };
    expect(rules(lint("I'd love to join the Freshman Insight Program this winter.", opts)).hard).toContain("wrong_program");
    expect(lint("I'd love to join the Sophomore Insight Program this winter.", opts).hard).toEqual([]);
    expect(lint("I'd love to join the Example Capital Sophomore Insight Program.", opts).hard).toEqual([]);
  });

  it("personal rules are hard", () => {
    const r = lint("I am passionate about markets and I love it — truly!", { personalRules: ["never say passionate", "no em dashes", "no exclamation points"] });
    expect(r.hard.filter((f) => f.rule === "personal_rule")).toHaveLength(3);
    expect(rules(lint("I'm passionately curious.", { personalRules: ['never say "passionate"'] })).hard).toContain("personal_rule");
    expect(rules(lint("I bring grit, focus, and humor.", { personalRules: ["no lists of three"] })).hard).toContain("personal_rule");
  });

  it("em dash is soft by default and hard when strict", () => {
    const t = "I learned a lot — mostly patience.";
    expect(rules(lint(t, {})).soft).toContain("em_dash");
    expect(rules(lint(t, {})).hard).toEqual([]);
    expect(rules(lint(t, { strict: true })).hard).toContain("em_dash");
    expect(rules(lint(t, { strict: true })).soft).not.toContain("em_dash");
  });

  it("catalog words stay soft (they are flags for judgment)", () => {
    const r = lint("The challenge matters and the fix was practical.", {});
    expect(r.hard).toEqual([]);
    expect(r.soft.filter((f) => f.rule === "ai_vocabulary")).toHaveLength(3);
  });

  it("generic openers and promotional words are soft", () => {
    expect(rules(lint("Ever since I was young I liked numbers.", {})).soft).toContain("generic_opener");
    expect(rules(lint("In today's fast-paced world, banks move fast.", {})).soft).toContain("generic_opener");
    expect(rules(lint("I am passionate about finance.", {})).soft).toContain("promotional");
    expect(rules(lint("The firm is renowned and groundbreaking.", {})).soft).toContain("promotional");
  });

  it("sameness over 40% 3-gram overlap with history is soft", () => {
    const prev = "At Golden Bear Coffee I ran weekend shifts for a team of 6 and cut prep time from 50 to 35 minutes.";
    const same = "At Golden Bear Coffee I ran weekend shifts for a team of 6, which taught me a lot.";
    expect(rules(lint(same, { history: [prev] })).soft).toContain("sameness");
    expect(rules(lint("I taught myself Python over one summer to scrape box scores.", { history: [prev] })).soft).not.toContain("sameness");
  });

  it("parses simple personal rules", () => {
    expect(parsePersonalRule("never say passionate")).toMatchObject({ kind: "phrase", value: "passionate" });
    expect(parsePersonalRule("Don't use 'leverage'")).toMatchObject({ kind: "phrase", value: "leverage" });
    expect(parsePersonalRule("no em dashes")).toMatchObject({ kind: "tell", value: "em_dash" });
    expect(parsePersonalRule("no 'not X but Y' contrasts")).toMatchObject({ kind: "tell", value: "negative_parallelism" });
    expect(parsePersonalRule("use contractions")).toBeNull();
  });
});
