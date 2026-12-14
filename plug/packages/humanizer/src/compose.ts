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

function sentencesFor(input: DraftInput, v: number): string[] {
  const { evidence: ev, firmFacts: ff, programTitle: prog, firmName: firm } = input;
  const facts = ev.filter((f) => f.kind !== "interview" && f.kind !== "sample");
  const story = ev.filter((f) => f.kind === "interview" || f.kind === "sample");
  const out: string[] = [];
  const learn = learnPhrase(input.track);
  switch (input.questionType) {
    case "why_firm": {
      const lead = ff[0]
        ? v % 2
          ? `One line in the ${prog} posting stood out to me: ${quote(ff[0].fact)}.`
          : `I read the posting for the ${prog} at ${firm} twice, and this line is what got me: ${quote(ff[0].fact)}.`
        : `I'm applying to the ${prog} at ${firm} because of what I've already started on my own.`;
      if (v % 3 === 2 && facts[0]) out.push(factSentence(facts[0], v), lead);
      else out.push(lead, ...(facts[0] ? [factSentence(facts[0], v)] : []));
      if (story[0]) out.push(...ownWords(story[0], 2, v));
      out.push(`What I want from the program is to learn ${learn}.`);
      if (ff[1]) out.push(`The posting also says ${quote(ff[1].fact)}, and I'd like to be in that room.`);
      if (facts[1]) out.push(factSentence(facts[1], v + 1));
      out.push(v % 2 ? "That's why I applied." : "I'd like to see that up close.");
      break;
    }
    case "why_role": {
      if (story[0]) {
        out.push(...ownWords(story[0], 3, v));
        out.push(v % 2 ? "Since then I've tried to get closer to the actual work." : "I've kept at it since then (mostly through school).");
      }
      for (const f of facts) out.push(factSentence(f, v));
      if (ff[0]) out.push(`The ${prog} posting mentions ${quote(ff[0].fact)}, which is the part I'm most curious about.`);
      out.push(`In the ${prog} I want to learn ${learn}.`);
      break;
    }
    case "about_you": {
      out.push(`I'm ${article(input.student.classYearWord)} at ${input.student.school}${input.student.major ? ` studying ${input.student.major}` : ""}.`);
      for (const f of facts.filter((f) => f.kind !== "education")) out.push(factSentence(f, v));
      if (story[0]) out.push(...ownWords(story[0], 2, v));
      break;
    }
    case "leadership":
    case "teamwork":
    case "challenge":
    case "project": {
      const org = facts[0]?.org;
      const intro: Record<string, string[]> = {
        leadership: org ? [`The best example I have is from ${org}.`, `Most of what I know about leading people comes from ${org}.`] : ["Here's one time I took charge of something."],
        teamwork: org ? [`One example from ${org} comes to mind.`, `My best team experience so far was at ${org}.`] : ["Here's one example of working with a group."],
        challenge: org ? [`Here's one problem I had to fix at ${org}.`, `The problem I think about most happened at ${org}.`] : ["Here's one problem I had to fix."],
        project: ["The project I'd point to first is one I did on my own time.", "Here's the project I'm proudest of so far."],
      };
      const opts = intro[input.questionType]!;
      if (story[0] && v % 4 !== 3) {
        out.push(...ownWords(story[0], 3, v));
        for (const f of facts) out.push(factSentence(f, v));
      } else {
        // the intro names the first fact's org, so they stay one unit
        if (facts[0]) out.push(`${opts[v % opts.length]!} ${factSentence(facts[0], v)}`);
        for (const f of facts.slice(1)) out.push(factSentence(f, v));
        for (const f of story) out.push(...ownWords(f, 3, v));
      }
      break;
    }
    case "diversity": {
      // only the student's own words about their background
      for (const f of story) out.push(...ownWords(f, 4));
      break;
    }
    case "anything_else": {
      const first = facts[0] ?? story[0];
      if (first) {
        const s = first.kind === "interview" || first.kind === "sample" ? ownWords(first, 2, v).join(" ") : factSentence(first, v);
        out.push(v % 2 && first.kind !== "award" ? `One more thing I'd add: ${lcFirst(stripEnd(s))}.` : s);
      }
      for (const f of [...facts.slice(1), ...story.filter((s) => s !== first)]) {
        if (f.kind === "interview" || f.kind === "sample") out.push(...ownWords(f, 2, v));
        else out.push(factSentence(f, v + 1));
      }
      break;
    }
    default: {
      for (const f of ev) out.push(...(f.kind === "interview" || f.kind === "sample" ? ownWords(f, 2, v) : [factSentence(f, v)]));
    }
  }
  return out.map((s) => mechanicalFix(s));
}
// Note: an entry in the returned list may hold two sentences that belong together; the composer keeps or drops them as a unit.

function target(limit: LengthLimit | null): { chars?: number; words?: number } {
  if (!limit) return { words: 140 };
  return { ...(limit.chars ? { chars: Math.floor(limit.chars * 0.95) } : {}), ...(limit.words ? { words: Math.floor(limit.words * 0.95) } : {}) };
}

export function composeOnce(input: DraftInput, v: number): string {
  let sents = sentencesFor(input, v).map((s) => (input.contractions ? contract(s) : expand(s)));
  // Skip sentences that mostly repeat a recent answer, as long as something is left to say.
  const history = input.lintOptions.history ?? [];
  if (history.length) {
    const fresh = sents.filter((s) => !history.some((h) => ngramOverlap(s, h) > 0.5));
    if (fresh.length && fresh.join(" ").split(/\s+/).length >= 15) sents = fresh;
  }
  const t = target(input.limit);
  const fitsT = (s: string) => (t.chars == null || s.length <= t.chars) && (t.words == null || wordCount(s) <= t.words);
  const picked: string[] = [];
  for (const s of sents) {
    const next = [...picked, s].join(" ");
    if (fitsT(next)) picked.push(s);
    else if (!picked.length) {
      picked.push(s);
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
