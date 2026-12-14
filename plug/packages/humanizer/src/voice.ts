// Deterministic stylometry (docs/04 §2). No LLM: the profile is computed from the student's own writing.
import type { VoiceInterview, VoiceProfile } from "@plug/core";
import { AI_WORDS, scanTells } from "./tells";
import { parsePersonalRule } from "./lint";

/** The founder's rules; the "strict" preset. */
export const STRICT_RULES = ["no em dashes", "no lists of three", "no 'not X but Y' contrasts", "no stacked punchy one-liners"];

const STOP = new Set(
  "a an the and or but of in on at to for by with from as is are was were be been being it its this that these those i me my we our us you your he she they them his her their what which who when where why how all any both each few more most other some such no nor not only own same so than too very can will just do does did doing have has had having would could should if then there here up down out over under again further once because until while about into through during before after above below off also get got really even like one two lot".split(" "),
);
const CASUAL = /\b(?:gonna|wanna|kinda|sorta|stuff|lol|pretty much|a lot|okay|ok|guess|honestly|basically|yeah|super|cool|tbh|kind of|sort of)\b/gi;
const CONTRACTION = /\b\w+(?:'|’)(?:s|t|re|ve|ll|d|m)\b/gi;
const EXPANDABLE = /\b(?:i am|i have|i would|i will|do not|does not|did not|is not|was not|can not|cannot|could not|it is|that is|there is|we are|they are|you are|would not|should not|have not)\b/gi;
const BRITISH = /\b(?:colour|favour|behaviour|honour|labour|organis(?:e|ed|ing|ation)|realis(?:e|ed|ing)|recognis(?:e|ed|ing)|analys(?:e|ed|ing)|centre|theatre|programme|travelled|travelling|licence|defence|maths|whilst|learnt)\b/gi;
const AMERICAN = /\b(?:color|favor|behavior|honor|labor|organiz(?:e|ed|ing|ation)|realiz(?:e|ed|ing)|recogniz(?:e|ed|ing)|analyz(?:e|ed|ing)|center|theater|traveled|traveling|license|defense|math)\b/gi;
const NEVER_CANDIDATES = ["passionate", "delve", "leverage", "tapestry", "spearheaded", "utilize", "synergy", "pivotal", "crucial", "showcase", "foster", "vibrant", "testament", "robust", "enhance"];

export interface TextFeatures {
  sentences: string[];
  sentenceLens: number[];
  meanSentenceLen: number;
  sdSentenceLen: number;
  shortSentenceRate: number;
  meanParagraphSentences: number;
  commasPerSentence: number;
  semicolonRate: number;
  colonRate: number;
  parenRate: number;
  questionRate: number;
  contractionRate: number;
  oxfordComma: boolean | null;
  formality: number;
  iRate: number;
  readingLevel: number;
  words: string[];
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 1 && /\w/.test(s));
}

function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return xs.length ? Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export function textFeatures(texts: string | string[]): TextFeatures {
  const list = (Array.isArray(texts) ? texts : [texts]).filter((t) => t && t.trim());
  const sentences = list.flatMap(splitSentences);
  const n = Math.max(1, sentences.length);
  const lens = sentences.map((s) => s.split(/\s+/).filter(Boolean).length);
  const paragraphs = list.flatMap((t) => t.split(/\n\s*\n/)).filter((p) => p.trim());
  const all = list.join("\n\n");
  const words = all.match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];
  const count = (re: RegExp) => (all.match(re) ?? []).length;
  const contractions = count(CONTRACTION);
  const expandable = count(EXPANDABLE);
  const oxfordYes = count(/\b\w+, \w+(?: \w+)?, (?:and|or) \w+/g);
  const oxfordNo = count(/\b\w+, \w+(?: \w+)? (?:and|or) \w+/g) - 0;
  const iCount = words.filter((w) => /^(?:i|i'm|i've|i'd|i'll|i’m|i’ve)$/i.test(w)).length;
  const casual = count(CASUAL);
  const syl = words.reduce((a, w) => a + syllables(w), 0);
  const readingLevel = words.length ? 0.39 * (words.length / n) + 11.8 * (syl / words.length) - 15.59 : 0;
  const contractionRate = contractions + expandable ? contractions / (contractions + expandable) : 0;
  const avgWordLen = words.length ? mean(words.map((w) => w.length)) : 4.5;
  // 1 = very casual, 5 = very formal
  let formality = 3 + (avgWordLen - 4.6) * 1.2 - contractionRate * 1.5 - Math.min(1, (casual / n) * 2) - Math.min(0.5, count(/!/g) / n);
  formality = Math.max(1, Math.min(5, formality));
  return {
    sentences,
    sentenceLens: lens,
    meanSentenceLen: r2(mean(lens)),
    sdSentenceLen: r2(sd(lens)),
    shortSentenceRate: r2(lens.filter((l) => l <= 6).length / n),
    meanParagraphSentences: r2(paragraphs.length ? sentences.length / paragraphs.length : sentences.length),
    commasPerSentence: r2(count(/,/g) / n),
    semicolonRate: r2(count(/;/g) / n),
    colonRate: r2(count(/:(?!\/\/)/g) / n),
    parenRate: r2(count(/\(/g) / n),
    questionRate: r2(count(/\?/g) / n),
    contractionRate: r2(contractionRate),
    oxfordComma: oxfordYes + oxfordNo === 0 ? null : oxfordYes >= oxfordNo,
    formality: r2(formality),
    iRate: r2(iCount / n),
    readingLevel: r2(Math.max(0, readingLevel)),
    words: words.map((w) => w.toLowerCase().replace(/’/g, "'")),
  };
}

function opener(text: string): "scene" | "fact" | "claim" {
  const first = splitSentences(text)[0] ?? "";
  if (/\d/.test(first)) return "fact";
  if (/^(?:when|at|on|in|last|the (?:first|summer|night|day|morning)|my (?:uncle|mom|dad|family|grandmother|first)|every|one (?:day|night|summer))\b/i.test(first)) return "scene";
  if (/\b(?:was|were|had|ran|sat|walked|got|told|grew)\b/i.test(first) && /\b(?:my|our|the)\b/i.test(first)) return "scene";
  return "claim";
}

function exemplarCandidates(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) {
    for (const para of t.split(/\n\s*\n/)) {
      const sents = splitSentences(para);
      for (let i = 0; i < sents.length; i += 3) {
        const chunk = sents.slice(i, i + 3).join(" ");
        if (chunk.split(/\s+/).length >= 8) out.push(chunk);
      }
    }
  }
  return out;
}

function neverWordsFrom(rules: string[]): string[] {
  return rules
    .map(parsePersonalRule)
    .filter((r) => r?.kind === "phrase")
    .map((r) => r!.value.toLowerCase());
}

export function buildVoiceProfile(input: { samples: string[]; interview: VoiceInterview; personalRules?: string[]; strict?: boolean }): VoiceProfile {
  const interviewTexts = [input.interview.whyIndustry, input.interview.ledSomething, input.interview.proudOf].filter((t): t is string => !!t?.trim());
  const texts = [...input.samples.filter((s) => s.trim()), ...interviewTexts];
  const f = textFeatures(texts);

  const freq = new Map<string, number>();
  for (const w of f.words) {
    const k = w.replace(/'s$/, "");
    if (k.length < 3 || STOP.has(k) || /'/.test(k)) continue;
    freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  const favoriteWords = [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([w]) => w);
  const used = new Set(f.words);
  const personalRules = [...new Set([...(input.personalRules ?? []).map((r) => r.trim()).filter(Boolean), ...(input.strict ? STRICT_RULES : [])])];
  const neverWords = [...new Set([...neverWordsFrom(personalRules), ...NEVER_CANDIDATES.filter((w) => !used.has(w))])];
  const all = texts.join(" ");
  const brit = (all.match(BRITISH) ?? []).length;
  const amer = (all.match(AMERICAN) ?? []).length;

  const storyBank: VoiceProfile["storyBank"] = [];
  const titles: Record<keyof VoiceInterview, string> = { whyIndustry: "How I got interested", ledSomething: "Something I led", proudOf: "Something I'm proud of" };
  for (const k of ["whyIndustry", "ledSomething", "proudOf"] as const) {
    const t = input.interview[k]?.trim();
    if (t) storyBank.push({ title: titles[k], text: t, source: `interview.${k}` });
  }

  // 3 exemplars: the student's own passages with the fewest AI tells, middling length first.
  const cands = exemplarCandidates(texts).map((t, i) => {
    const tells = scanTells(t).flags.length;
    const wc = t.split(/\s+/).length;
    return { t, i, score: tells * 10 + Math.abs(wc - 45) / 10 };
  });
  cands.sort((a, b) => a.score - b.score || a.i - b.i);
  const exemplars = cands.slice(0, 3).map((c) => c.t);

  const openers = [...new Set(texts.map(opener))];
  return {
    rhythm: { meanSentenceLen: f.meanSentenceLen, sdSentenceLen: f.sdSentenceLen, shortSentenceRate: f.shortSentenceRate, meanParagraphSentences: f.meanParagraphSentences },
    punctuation: {
      commasPerSentence: f.commasPerSentence, semicolonRate: f.semicolonRate, colonRate: f.colonRate, parenRate: f.parenRate,
      questionRate: f.questionRate, contractionRate: f.contractionRate, oxfordComma: f.oxfordComma,
    },
    register: { formality: Math.round(f.formality), iRate: f.iRate, openers: openers.length ? openers : ["claim"] },
    vocabulary: { readingLevel: f.readingLevel, favoriteWords, neverWords, spelling: brit > amer ? "british" : "american" },
    storyBank,
    personalRules,
    strict: !!input.strict,
    exemplars,
  };
}

const closeness = (a: number, b: number, scale: number) => Math.max(0, 1 - Math.abs(a - b) / scale);

/** 0..1: how close the text's stylometry is to the student's profile. */
export function voiceMatch(text: string, profile: VoiceProfile): number {
  if (!text.trim()) return 0;
  const f = textFeatures(text);
  const parts: Array<[number, number]> = [
    [closeness(f.meanSentenceLen, profile.rhythm.meanSentenceLen, Math.max(8, profile.rhythm.meanSentenceLen)), 2],
    [closeness(f.sdSentenceLen, profile.rhythm.sdSentenceLen, Math.max(6, profile.rhythm.sdSentenceLen * 1.5)), 1],
    [closeness(f.commasPerSentence, profile.punctuation.commasPerSentence, 1.5), 1],
    [closeness(f.contractionRate, profile.punctuation.contractionRate, 0.8), 1.5],
    [closeness(f.iRate, profile.register.iRate, 1.5), 1],
    [closeness(f.formality, profile.register.formality, 3), 1],
    [closeness(f.readingLevel, profile.vocabulary.readingLevel, 10), 1],
    [closeness(f.parenRate + f.semicolonRate + f.colonRate, profile.punctuation.parenRate + profile.punctuation.semicolonRate + profile.punctuation.colonRate, 1), 1],
  ];
  const never = new Set(profile.vocabulary.neverWords);
  const hits = f.words.filter((w) => never.has(w)).length;
  parts.push([hits ? Math.max(0, 1 - hits * 0.5) : 1, 1.5]);
  const brit = (text.match(BRITISH) ?? []).length;
  const amer = (text.match(AMERICAN) ?? []).length;
  const spellOk = profile.vocabulary.spelling === "british" ? amer === 0 || brit >= amer : brit === 0;
  parts.push([spellOk ? 1 : 0.3, 0.5]);
  const fav = new Set(profile.vocabulary.favoriteWords);
  if (fav.size) parts.push([Math.min(1, 0.6 + f.words.filter((w) => fav.has(w)).length * 0.2), 0.5]);
  const total = parts.reduce((a, [, w]) => a + w, 0);
  return r2(parts.reduce((a, [s, w]) => a + s * w, 0) / total);
}

// ---------- learning from edits ----------

const tokens = (s: string) => (s.toLowerCase().replace(/’/g, "'").match(/[a-z][a-z'-]*/g) ?? []);
const LEARN_THRESHOLD = 3;

/**
 * Turn recurring edit patterns into profile updates. A pattern seen 3 times becomes a personal rule:
 * a word the student keeps deleting becomes "never say X"; removing em dashes 3 times becomes "no em dashes";
 * adding contractions 3 times moves the contraction habit up and adds "use contractions".
 */
export function learnFromEdits(profile: VoiceProfile, edits: Array<{ before: string; after: string }>): VoiceProfile {
  const removed = new Map<string, number>();
  let dashCuts = 0;
  let contractionAdds = 0;
  let exclaimCuts = 0;
  for (const { before, after } of edits) {
    const b = new Map<string, number>();
    const a = new Map<string, number>();
    for (const t of tokens(before)) b.set(t, (b.get(t) ?? 0) + 1);
    for (const t of tokens(after)) a.set(t, (a.get(t) ?? 0) + 1);
    for (const [w, c] of b) {
      if (STOP.has(w) || w.length < 3 || w.includes("'")) continue;
      if ((a.get(w) ?? 0) < c) removed.set(w, (removed.get(w) ?? 0) + 1);
    }
    const dash = /—|\s(?:--|–|-)\s/g;
    if ((before.match(dash) ?? []).length > (after.match(dash) ?? []).length) dashCuts++;
    if ((after.match(CONTRACTION) ?? []).length > (before.match(CONTRACTION) ?? []).length) contractionAdds++;
    if ((before.match(/!/g) ?? []).length > (after.match(/!/g) ?? []).length) exclaimCuts++;
  }
  const rules = [...profile.personalRules];
  const has = (r: string) => rules.some((x) => x.toLowerCase() === r.toLowerCase());
  const addRule = (r: string) => {
    if (!has(r)) rules.push(r);
  };
  const never = new Set(profile.vocabulary.neverWords);
  for (const [w, c] of [...removed.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    if (c >= LEARN_THRESHOLD) {
      addRule(`never say "${w}"`);
      never.add(w);
    }
  }
  if (dashCuts >= LEARN_THRESHOLD) addRule("no em dashes");
  if (exclaimCuts >= LEARN_THRESHOLD) addRule("no exclamation points");
  let contractionRate = profile.punctuation.contractionRate;
  if (contractionAdds >= LEARN_THRESHOLD) {
    contractionRate = r2(Math.min(1, Math.max(contractionRate, 0.5) + 0.1));
    addRule("use contractions");
  }
  // Blend the rhythm of the student's edited text into the profile (weekly drift, 20%).
  const afters = edits.map((e) => e.after).filter((t) => t.trim());
  const rhythm = { ...profile.rhythm };
  if (afters.length) {
    const f = textFeatures(afters);
    rhythm.meanSentenceLen = r2(rhythm.meanSentenceLen * 0.8 + f.meanSentenceLen * 0.2);
    rhythm.sdSentenceLen = r2(rhythm.sdSentenceLen * 0.8 + f.sdSentenceLen * 0.2);
    rhythm.shortSentenceRate = r2(rhythm.shortSentenceRate * 0.8 + f.shortSentenceRate * 0.2);
  }
  return {
    ...profile,
    rhythm,
    punctuation: { ...profile.punctuation, contractionRate },
    vocabulary: { ...profile.vocabulary, neverWords: [...never] },
    personalRules: rules,
  };
}

/** Words from the AI catalog, exported for the drafter prompt. */
export const CATALOG_WORDS = AI_WORDS;
