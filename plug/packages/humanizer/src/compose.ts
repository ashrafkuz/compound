// Template drafter used by the fake LLM (tests, evals, keyless local dev). Builds answers only from the
// selected evidence and firm facts, following the writing rules, and checks its own output with the linter.
import type { Industry, LengthLimit, QuestionType } from "@plug/core";
import { wordCount } from "@plug/core";
import type { EvidenceFact } from "./evidence";
import { cleanOrg } from "./records";
import { lint, ngramOverlap, type LintOptions } from "./lint";
import { contract, enforceLimit, expand, mechanicalFix, ruleBasedRevise, sentencesOf } from "./fixes";

export interface DraftInput {
  question: string;
  questionType: QuestionType;
  limit: LengthLimit | null;
  firmName: string;
  programTitle: string;
  track?: Industry | null;
  evidence: EvidenceFact[];
  firmFacts: Array<{ fact: string; url: string }>;
  student: { school: string; major: string | null; classYearWord: string };
  contractions: boolean;
  lintOptions: LintOptions;
  variant: number;
  avoid?: string[];
  instruction?: string;
  current?: string;
}

const VERB_START = /^(?:ran|led|built|cut|wrote|made|taught|pitched|grew|won|sold|set|kept|drove|took|gave|helped|started|created|designed|organized|managed|trained|tutored|coached|raised|launched|analyzed|researched|developed|planned|recruited|hosted|presented|coordinated|reduced|increased|improved|redid|rebuilt|founded|co-founded|ran|worked|served|handled|answered|scheduled|tracked|reviewed|prepared|translated|volunteered|mentored|edited|published|studied|competed|placed|finished|automated|scraped|modeled|valued|interviewed|surveyed|wrote|shot|filmed|cooked|delivered|opened|closed|counted|balanced|did|used)\b/i;

const article = (t: string) => (/^[aeiou]/i.test(t) && !/^(?:uni|use|one)/i.test(t) ? `an ${t}` : `a ${t}`);
const stripEnd = (s: string) => s.trim().replace(/[.;:,!]+$/, "");
const lcFirst = (s: string) => (s.length > 1 && /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

function factSentence(f: EvidenceFact, v: number): string {
  const b = stripEnd(cleanOrg(mechanicalFix(f.fact)));
  if ((f.kind === "experience" || f.kind === "leadership") && f.org && f.title) {
    const verbal = VERB_START.test(b) || /^[A-Z][a-z]+ed\b/.test(b);
    const title = article(f.title);
    if (!verbal) return `At ${f.org}, where I was ${title}, one thing I worked on: ${lcFirst(b)}.`;
    const clause = lcFirst(b);
    switch (v % 4) {
      case 0: return `At ${f.org}, where I was ${title}, I ${clause}.`;
      case 1: return `As ${title} at ${f.org}, I ${clause}.`;
      case 2: return `I ${clause} while I was ${title} at ${f.org}.`;
      default: return `At ${f.org} (I was ${title}), I ${clause}.`;
    }
  }
  if (f.kind === "award") return v % 2 ? `One thing I'm proud of: ${b}.` : `I was also recognized for this: ${b}.`;
  if (f.kind === "skills") return `The tools I know best are ${b}.`;
  if (f.kind === "education") return `I'm studying ${b}.`;
  // interview answers and writing samples are the student's own words
  return b + (/[.!?]$/.test(f.fact.trim()) ? f.fact.trim().slice(-1) : ".");
}

/** The student's own words, trimmed to the first n sentences. */
function ownWords(f: EvidenceFact, n: number, v = 0): string[] {
  const all = sentencesOf(mechanicalFix(f.fact));
  // later variants start further into the story, so repeated stories don't repeat word for word
  const start = all.length > n ? Math.floor(v / 4) % (all.length - n + 1) : 0;
  return all.slice(start, start + n);
}

const LEARN: Partial<Record<Industry, string>> = {
  finance_ib: "how a deal team builds its numbers and checks them",
  finance_st: "how a trading desk reads the market each morning",
  finance_am: "how a portfolio team decides what to own",
  finance_pe_vc: "how an investment team decides a company is worth backing",
  consulting: "how a case team turns a messy client question into a plan",
  tech_swe: "how engineers there ship code and test it",
  tech_pm: "how a product team decides what to build next",
  tech_data: "how analysts there turn raw data into decisions",
};
const learnPhrase = (t?: Industry | null) => (t && LEARN[t]) || "how the people there do this work day to day";

function quote(f: string) {
  const q = stripEnd(mechanicalFix(f)).replace(/"/g, "'");
  return `"${q}"`;
}

type Role = "frame" | "fact" | "closer";
interface Unit {
  text: string;
  role: Role;
}

const swapPronouns = (s: string) =>
  s.replace(/\byou are\b/gi, "I am").replace(/\byou were\b/gi, "I was").replace(/\byou've\b/gi, "I've").replace(/\byourself\b/gi, "myself")
    .replace(/\byour\b/gi, "my").replace(/\byou\b/gi, "I");

/** Pull the situation out of the question, so each answer's framing matches its own prompt. */
export function questionEcho(question: string): { kind: "time"; clause: string } | { kind: "np"; np: string } | null {
  const q = question.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const cut = (x: string) => x.split(/,| and (?:what|how|why)\b| and the\b|\?|\.|;/)[0]!.trim();
  const t = /\b(?:a|one) (?:time|situation|moment) (?:when |where |that |in which )?you ([^?.]+)/i.exec(q);
  if (t) {
    const clause = swapPronouns(cut(t[1]!)).replace(/^I /, "");
    if (clause.split(/\s+/).length >= 1 && clause.split(/\s+/).length <= 10) return { kind: "time", clause };
  }
  const n = /\b(?:describe|tell us about|walk us through|share|what is) (?:a|an|one|your) ([^?.]+)/i.exec(q);
  if (n) {
    const np = swapPronouns(cut(n[1]!));
    if (np.split(/\s+/).length <= 8) return { kind: "np", np };
  }
  return null;
}

function frameFor(input: DraftInput, org: string | undefined, v: number): string | null {
  const e = questionEcho(input.question);
  const at = org ? `at ${org}` : "";
  if (e?.kind === "time") {
    const forms = org
      ? [`Asked for a time I ${e.clause}, I'd point to my work ${at}.`, `For a time I ${e.clause}, I'd pick ${org}.`, `When I think of a time I ${e.clause}, I think of ${org}.`]
      : [`Here's a time I ${e.clause}.`, `For a time I ${e.clause}, here's what I'd pick.`];
    return forms[v % forms.length]!;
  }
  if (e?.kind === "np") {
    const np = article(e.np);
    const forms = org
      ? [`For ${np}, I'd point to my time ${at}.`, `${np[0]!.toUpperCase()}${np.slice(1)}? My answer comes from ${org}.`, `My answer here starts ${at}.`]
      : [`For ${np}, here's what I'd point to.`, `${np[0]!.toUpperCase()}${np.slice(1)}? Here's mine.`];
    return forms[v % forms.length]!;
  }
  const generic: Partial<Record<QuestionType, string[]>> = {
    leadership: org ? [`The best example I have is from ${org}.`, `Most of what I know about leading people comes from ${org}.`, `I learned to run things ${at}.`] : ["Here's one time I took charge of something."],
    teamwork: org ? [`One example from ${org} comes to mind.`, `My best team experience so far was ${at}.`, `I'll use an example from ${org}.`] : ["Here's one example of working with a group."],
    challenge: org ? [`Here's one problem I had to fix ${at}.`, `The problem I think about most happened ${at}.`, `Something went wrong ${at}, and I had to sort it out.`] : ["Here's one problem I had to fix."],
    project: ["The project I'd point to first is one I did on my own time.", "Here's the project I'm proudest of so far.", "One thing I built stands out."],
    anything_else: ["One more thing I'd add.", "There's one thing the rest of my application may not show.", "Here's something I didn't get to say elsewhere."],
  };
  const g = generic[input.questionType];
  return g ? g[v % g.length]! : null;
}

const CLOSERS: Partial<Record<QuestionType, string[]>> = {
  leadership: ["I'd want to lead something like that again, with more time to plan.", "That's still the example I go back to when I think about running a group.", "It's a small example, but it's an honest one.", "I'd do a few things sooner next time; the rest I'd keep."],
  teamwork: ["Most of what I know about working in a group started there.", "I'd take the same approach on a new team.", "I liked the work more because we did it together.", "That's the kind of team I'd want to be on again."],
  challenge: ["I'd handle it faster now, and I'd handle it the same way.", "It was a real problem, and I'm glad I was the one who fixed it.", "I still use what I figured out that week.", "Looking back, the fix was simple once I saw it."],
  project: ["I'd build it differently now, which is part of why I like it.", "It's still the thing I show people first.", "I'm still adding to it when I have a free weekend.", "It started small and I kept going."],
  other: ["That's the honest answer.", "It's the example I'd pick if I could only give one.", "I'd say the same thing in an interview."],
  about_you: ["That's most of me, in short.", "Those are the two parts of my life I'd start with.", "I'm happy to say more about either one."],
  anything_else: ["Thanks for reading this far.", "I wanted that to be somewhere in my application.", "I think it says something the rest doesn't."],
};

const LEARN_FORMS = [
  (l: string) => `What I want from the program is to learn ${l}.`,
  (l: string) => `The main thing I hope to learn there is ${l}.`,
  (l: string) => `I'd like to spend the program learning ${l}.`,
  (l: string) => `Most of all, I want to see ${l}.`,
];

function isStory(f: EvidenceFact) {
  return f.kind === "interview" || f.kind === "sample";
}

/** Order evidence fresh-first (least overlap with recent answers), rotated by variant so answers lead with different facts. */
function orderEvidence(ev: EvidenceFact[], history: string[], v: number): EvidenceFact[] {
  const rot = ev.length ? ev.map((_, i) => ev[(i + v) % ev.length]!) : [];
  const stale = (f: EvidenceFact) => (history.length ? Math.max(...history.map((h) => ngramOverlap(f.fact, h))) : 0);
  return rot.map((f, i) => ({ f, i, s: stale(f) > 0.5 ? 1 : 0 })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.f);
}

function unitsFor(input: DraftInput, v: number): Unit[] {
  const { firmFacts: ff, programTitle: prog, firmName: firm } = input;
  const history = input.lintOptions.history ?? [];
  const ev = orderEvidence(input.evidence, history, Math.floor(v / 2));
  const facts = ev.filter((f) => !isStory(f));
  const story = ev.filter(isStory);
  const out: Unit[] = [];
  const fact = (text: string) => out.push({ text, role: "fact" });
  const frame = (text: string) => out.push({ text, role: "frame" });
  const closer = (list: string[] | undefined, k = 0) => {
    if (list?.length) out.push({ text: list[(v + k + hashStr(input.question)) % list.length]!, role: "closer" });
  };
  const learn = learnPhrase(input.track);
  const learnSentence = LEARN_FORMS[(v + hashStr(input.question)) % LEARN_FORMS.length]!(learn);
  switch (input.questionType) {
    case "why_firm": {
      const leads = ff[0]
        ? [
            `One line in the ${prog} posting stood out to me: ${quote(ff[0].fact)}.`,
            `I read the posting for the ${prog} at ${firm} twice, and this line is what got me: ${quote(ff[0].fact)}.`,
            `The ${prog} description says ${quote(ff[0].fact)}, and that's the reason I'm applying.`,
          ]
        : [`I'm applying to the ${prog} at ${firm} because of what I've already started on my own.`, `My reason for applying to the ${prog} is simple, and it starts with what I've done so far.`];
      const lead = leads[v % leads.length]!;
      if (v % 3 === 2 && facts[0]) {
        fact(factSentence(facts[0], v));
        frame(lead);
      } else {
        frame(lead);
        if (facts[0]) fact(factSentence(facts[0], v));
      }
      if (story[0]) fact(ownWords(story[0], 2, v).join(" "));
      frame(learnSentence);
      if (ff[1]) frame(`The posting also says ${quote(ff[1].fact)}, and I'd like to be in that room.`);
      if (facts[1]) fact(factSentence(facts[1], v + 1));
      closer(["That's why I applied.", "I'd like to see that up close.", "That's the part I can't get from a class."]);
      break;
    }
    case "why_role": {
      if (story[0] && v % 2 === 0) {
        // "since then" only makes sense right after the story, so they are one unit
        fact(`${ownWords(story[0], 3, v).join(" ")} ${v % 4 ? "Since then I've tried to get closer to the actual work." : "I've kept at it since then (mostly through school)."}`);
      } else {
        frame(["I got here gradually.", "My interest started small.", "The short version: I kept going back to it."][v % 3]!);
        if (story[0]) fact(ownWords(story[0], 2, v).join(" "));
      }
      for (const f of facts) fact(factSentence(f, v));
      if (ff[0]) frame(`The ${prog} posting mentions ${quote(ff[0].fact)}, which is the part I'm most curious about.`);
      frame(learnSentence);
      break;
    }
    case "about_you": {
      const { classYearWord: yr, school, major } = input.student;
      const opens = [
        `I'm ${article(yr)} at ${school}${major ? ` studying ${major}` : ""}.`,
        major ? `I study ${major} at ${school}, where I'm ${article(yr)}.` : `I'm ${article(yr)} at ${school}.`,
        `Right now I'm ${article(yr)} at ${school}${major ? ` (${major})` : ""}.`,
      ];
      frame(opens[v % opens.length]!);
      for (const f of facts.filter((f) => f.kind !== "education")) fact(factSentence(f, v));
      if (story[0]) fact(ownWords(story[0], 2, v).join(" "));
      closer(CLOSERS.about_you);
      break;
    }
    case "leadership":
    case "teamwork":
    case "challenge":
    case "project":
    case "other": {
      // frames name an org only when the leading fact is a job or club role
      const roleFacts = facts.filter((f) => f.kind === "experience" || f.kind === "leadership");
      const lead = roleFacts[0] ?? facts[0];
      const others = facts.filter((f) => f !== lead);
      const f0 = frameFor(input, lead && (lead.kind === "experience" || lead.kind === "leadership") ? lead.org : undefined, v);
      if (story[0] && v % 3 === 0) {
        fact(ownWords(story[0], 3, v).join(" "));
        for (const f of facts) fact(factSentence(f, v));
      } else {
        // the frame names the first fact's org, so they stay one unit
        if (lead) fact(`${f0 ? `${f0} ` : ""}${factSentence(lead, v)}`);
        else if (f0) frame(f0);
        for (const f of others) fact(factSentence(f, v));
        for (const f of story) fact(ownWords(f, 3, v).join(" "));
      }
      closer(CLOSERS[input.questionType]);
      break;
    }
    case "diversity": {
      // only the student's own words about their background
      for (const f of story) fact(ownWords(f, 4).join(" "));
      break;
    }
    case "anything_else": {
      const f0 = frameFor(input, undefined, v);
      if (f0) frame(f0);
      for (const f of [...facts, ...story]) fact(isStory(f) ? ownWords(f, 2, v).join(" ") : factSentence(f, v));
      closer(CLOSERS.anything_else);
      break;
    }
    default: {
      for (const f of ev) fact(isStory(f) ? ownWords(f, 2, v).join(" ") : factSentence(f, v));
    }
  }
  return out.map((u) => ({ ...u, text: mechanicalFix(u.text) }));
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function target(limit: LengthLimit | null): { chars?: number; words?: number } {
  if (!limit) return { words: 140 };
  return { ...(limit.chars ? { chars: Math.floor(limit.chars * 0.95) } : {}), ...(limit.words ? { words: Math.floor(limit.words * 0.95) } : {}) };
}

export function composeOnce(input: DraftInput, v: number): string {
  let units = unitsFor(input, v).map((u) => ({ ...u, text: input.contractions ? contract(u.text) : expand(u.text) }));
  // Drop fact units that mostly repeat a recent answer, as long as one fresh fact is left to say.
  const history = input.lintOptions.history ?? [];
  if (history.length) {
    const repeated = (u: Unit) => u.role === "fact" && history.some((h) => ngramOverlap(u.text, h) > 0.5);
    const facts = units.filter((u) => u.role === "fact");
    if (facts.some((u) => !repeated(u))) units = units.filter((u) => !repeated(u));
    else if (facts.length > 1) {
      // everything has been said before: keep only the least-repeated fact
      const score = (u: Unit) => Math.max(...history.map((h) => ngramOverlap(u.text, h)));
      const keep = facts.reduce((a, b) => (score(b) < score(a) ? b : a));
      units = units.filter((u) => u.role !== "fact" || u === keep);
    }
  }
  const t = target(input.limit);
  const fitsT = (s: string) => (t.chars == null || s.length <= t.chars) && (t.words == null || wordCount(s) <= t.words);
  const picked: string[] = [];
  for (const u of units) {
    const next = [...picked, u.text].join(" ");
    if (fitsT(next)) picked.push(u.text);
    else if (!picked.length) {
      picked.push(u.text);
      break;
    }
  }
  return enforceLimit(picked.join(" "), input.limit ?? undefined);
}

function cost(text: string, opts: LintOptions): number {
  if (!text.trim()) return 10_000;
  const r = lint(text, opts);
  return r.hard.length * 100 + r.soft.length;
}

/** Try several variants and keep the first one with no lint flags (or the one with the fewest). */
export function composeAnswer(input: DraftInput): string {
  let best = "";
  let bestCost = Infinity;
  for (let k = 0; k < 16; k++) {
    let text = composeOnce(input, input.variant + k);
    if (input.current && text === input.current) continue;
    let c = cost(text, input.lintOptions);
    if (c > 0) {
      const fixed = enforceLimit(ruleBasedRevise(text, lint(text, input.lintOptions).soft, { contractions: input.contractions }), input.limit ?? undefined);
      const fc = cost(fixed, input.lintOptions);
      if (fc < c) [text, c] = [fixed, fc];
    }
    if (c < bestCost) [best, bestCost] = [text, c];
    if (c === 0) break;
  }
  return best;
}
