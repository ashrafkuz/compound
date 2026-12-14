// Faithful TypeScript port of tools/check_tells.py (Ashraf's AI-tell scanner).
// Same word lists, same regexes, same order of flags. tools/check_tells_crosscheck.py keeps the two in sync.
//
// Python's `re` is Unicode-aware for str patterns (\w, \b, \d), JavaScript's is ASCII-only even with the
// `u` flag, so every pattern goes through `py()` which rewrites \w, \b and \d into Unicode property classes.

export interface TellFlag {
  kind: string;
  /** 1-based line number, 0 for whole-text (rhythm) flags. */
  line: number;
  snippet: string;
}

export interface RhythmStats {
  sentences: number;
  mean_len: number;
  stdev_len: number;
  share_8_to_20: number;
}

export const AI_WORDS = [
  // 2023 to mid-2024
  "additionally", "boasts", "boast", "bolstered", "bolster", "crucial", "delve", "delves",
  "delving", "emphasizing", "emphasising", "enduring", "garner", "garnered", "intricate",
  "intricacies", "interplay", "meticulous", "meticulously", "pivotal", "underscore",
  "underscores", "underscoring", "tapestry", "testament", "valuable", "vibrant",
  // mid-2024 to mid-2026
  "align with", "aligns with", "aligned with", "enhance", "enhances", "enhancing", "enhanced",
  "foster", "fosters", "fostering", "fostered", "highlight", "highlights", "highlighting",
  "highlighted", "showcase", "showcases", "showcasing", "showcased", "robust", "deep dive",
  // mid-2026 onward
  "challenge", "challenges", "clearer", "dependable", "echoed", "echoes", "leverage",
  "leveraging", "leveraged", "matters", "multifaceted", "practical", "prioritize",
  "prioritizing", "prioritized", "quietly", "steady", "steadily", "universally",
  // Grok
  "causal", "empirical", "correlate",
];

const W = "\\p{L}\\p{N}_";
/** Translate a Python `re` pattern (as used in check_tells.py) into a Unicode-aware JS pattern source. */
export function py(src: string): string {
  let out = "";
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "\\" && i + 1 < src.length) {
      const n = src[i + 1]!;
      i++;
      if (n === "w") out += inClass ? W : `[${W}]`;
      else if (n === "d") out += "\\p{Nd}";
      else if (n === "b" && !inClass) out += `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))`;
      else if (n === " ") out += " ";
      else out += "\\" + n;
      continue;
    }
    if (c === "[" && !inClass) inClass = true;
    else if (c === "]" && inClass) inClass = false;
    out += c;
  }
  return out;
}

const rx = (src: string, flags = "giu") => new RegExp(py(src), flags);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const KEY_ADJ = rx(String.raw`\bkey\s+(?:role|moment|factor|player|part|takeaway|insight|figure|turning|component|aspect|driver|area|theme)s?\b`);
const LANDSCAPE_ABSTRACT = rx(String.raw`\b(?:evolving|changing|shifting|political|digital|competitive|business|media|cultural|educational|tech|startup)\s+landscape\b`);

export const PHRASES: Record<string, string[]> = {
  "significance/legacy inflation": [
    String.raw`\bstands? as\b`, String.raw`\bserves? as\b`, String.raw`\bis a testament\b`, String.raw`\ba testament to\b`,
    String.raw`\bis a reminder\b`, String.raw`\b(?:crucial|pivotal|vital|significant|key) (?:role|moment)\b`,
    String.raw`\breflects? (?:a )?broader\b`, String.raw`\bsymboli[sz]ing\b`, String.raw`\bsetting the stage\b`,
    String.raw`\bmark(?:s|ed|ing)? a (?:shift|turning point|milestone)\b`, String.raw`\bturning point\b`,
    String.raw`\bevolving landscape\b`, String.raw`\bfocal point\b`, String.raw`\bindelible mark\b`, String.raw`\bdeeply rooted\b`,
    String.raw`\blasting (?:impact|legacy|influence)\b`,
  ],
  "notability / media name-dropping": [
    String.raw`\bindependent coverage\b`, String.raw`\bmedia outlets?\b`, String.raw`\btrade publications?\b`,
    String.raw`\b(?:featured|profiled) in\b`, String.raw`\bactive social media presence\b`, String.raw`\bleading expert\b`,
  ],
  "promotional tone": [
    String.raw`\bnestled\b`, String.raw`\bin the heart of\b`, String.raw`\bgroundbreaking\b`, String.raw`\brenowned\b`,
    String.raw`\bdiverse array\b`, String.raw`\bcommitment to\b`, String.raw`\bnatural beauty\b`, String.raw`\brich (?:cultural |history|heritage|tradition)`,
    String.raw`\bprofound\b`, String.raw`\bexemplif(?:y|ies)\b`, String.raw`\bgame[- ]changer\b`, String.raw`\bcutting[- ]edge\b`,
    String.raw`\bseamless(?:ly)?\b`, String.raw`\btransformative\b`,
  ],
  "vague association": [
    String.raw`\b(?:in )?(?:connection|association) (?:with|to)\b`, String.raw`\bconnected (?:with|to)\b`,
    String.raw`\b(?:particularly |widely )?associated with\b`,
  ],
  "weasel attribution": [
    String.raw`\bexperts (?:argue|say|believe|note)\b`, String.raw`\bobservers (?:have )?(?:cited|noted|argue)\b`,
    String.raw`\bsome critics\b`, String.raw`\bindustry reports\b`, String.raw`\bseveral (?:sources|publications)\b`,
    String.raw`\bmany (?:believe|argue|say)\b`, String.raw`\bit is widely (?:believed|accepted)\b`,
  ],
  "challenges/future formula": [
    String.raw`\bdespite (?:its|their|these|this)\b.*\bchallenges?\b`, String.raw`\bfaces? (?:several |many |numerous )?challenges\b`,
    String.raw`\bfuture (?:outlook|prospects)\b`, String.raw`\bthe future (?:looks|is) bright\b`,
  ],
  "copula avoidance": [
    String.raw`\bfunctions as\b`, String.raw`\boperates as\b`, String.raw`\brefers to\b`,
    String.raw`\bholds the distinction\b`, String.raw`\bventured into\b`,
  ],
  "negative parallelism": [
    String.raw`\bnot only\b`, String.raw`\bnot just\b`, String.raw`\bnot merely\b`, String.raw`\bnot simply\b`,
    String.raw`\b(?:it|this|that)(?:'s| is| was) not (?:about )?\w+[^.;]{0,40}[,;] (?:it|this|that)(?:'s| is| was)\b`,
    String.raw`\bisn't (?:just |about )?[^.;]{0,40}[,;] it's\b`, String.raw`\bwasn't (?:just )?[^.;]{0,40}[,;] it was\b`,
    String.raw`\brather than\b`, String.raw`\binstead of simply\b`, String.raw`\bno \w+, no \w+, just\b`,
    String.raw`\bless \w+, more \w+\b`, String.raw`\bmore than just\b`,
  ],
  "chatbot residue": [
    String.raw`\bcertainly!`, String.raw`\bof course!`, String.raw`\bgreat question\b`, String.raw`\byou're absolutely right\b`,
    String.raw`\bi hope this helps\b`, String.raw`\bwould you like\b`, String.raw`\blet me know\b`, String.raw`\bis there anything else\b`,
    String.raw`\bhere is a\b`, String.raw`\bhere's a (?:revised|polished|humanized|rewritten)\b`,
    String.raw`\bfeel free to\b`, String.raw`\bhappy to help\b`,
  ],
  "source-hedging disclaimer": [
    String.raw`\bwhile specific details are\b`, String.raw`\bnot widely (?:available|documented|disclosed)\b`,
    String.raw`\bbased on (?:the )?available information\b`, String.raw`\bin the (?:provided|available) sources\b`,
    String.raw`\bshould be (?:treated|presented|understood) as\b`, String.raw`\bdoes not by itself\b`,
    String.raw`\bmaintains a low profile\b`, String.raw`\bkeeps personal details private\b`,
    String.raw`\bas of my last (?:knowledge )?update\b`, String.raw`\bas an ai\b`,
  ],
  "didactic disclaimer / summary closer": [
    String.raw`\bit(?:'s| is) (?:important|crucial|critical|worth) (?:to )?(?:note|noting|remember|consider)`,
    String.raw`\bworth noting\b`, String.raw`\bin summary\b`, String.raw`\bin conclusion\b`, String.raw`^\s*overall,`, String.raw`\bmay vary\b`,
    String.raw`\bultimately,`,
  ],
  "customer-service register": [
    String.raw`\bi hope (?:this|my) (?:message|email|note) finds you well\b`, String.raw`\bi am writing to\b`,
    String.raw`\bi understand (?:the|your) concerns?\b`, String.raw`\bcarefully reviewed\b`,
    String.raw`\bapologi[sz]e for any inconvenience\b`, String.raw`\bdear [a-z ]*team\b`,
  ],
  placeholder: [
    String.raw`\[(?:your|insert|name|company|date|link|title|role)[^\]]*\]`, String.raw`\b20\d\d-xx-xx\b`,
    String.raw`\(add [^)]*here\)`, String.raw`\bINSERT_`,
  ],
};

const TRAILING_ING = rx(
  String.raw`,\s+(?:thereby\s+|thus\s+)?(highlighting|underscoring|emphasizing|ensuring|reflecting|symbolizing|` +
    String.raw`contributing|cultivating|fostering|encompassing|enhancing|showcasing|demonstrating|solidifying|` +
    String.raw`cementing|paving|signaling|illustrating|marking|shaping|reinforcing)\b[^.!?]*[.!?]`,
);
const TRIAD = rx(String.raw`\b[\w'-]+(?:\s[\w'-]+){0,3},\s+[\w'-]+(?:\s[\w'-]+){0,3},\s+(?:and|or)\s+[\w'-]+`);
const EM_DASH = rx(String.raw`—|(?<=\S)\s(?:--|–|-)\s`, "u");
const CURLY = /[“”‘’]/u;
const BOLD_LABEL_BULLET = rx(String.raw`^\s*(?:[-*•–]|\d+[.)])\s+\*\*[^*]+\*\*\s*:?`, "u");
const EMOJI = /[\u{1F300}-\u{1FAFF}☀-➿⭐✅]/u;
const HEADING = rx(String.raw`^\s*#{1,6}\s+(.+)$`, "u");
const BULLET_LINE = rx(String.raw`^\s*(?:[-*•]|\d+[.)])\s+`, "u");
const SMALL_WORDS = new Set(["a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "to", "for", "by", "with", "vs", "from", "as"]);

const WORD_RES = AI_WORDS.map((w) => [w, new RegExp(py(`\\b${escapeRe(w)}\\b`), "giu")] as const);
const PHRASE_RES = Object.entries(PHRASES).map(([k, v]) => [k, v.map((p) => rx(p))] as const);

/** Python str.splitlines() */
export function splitLines(text: string): string[] {
  if (!text) return [];
  const parts = text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (/(?:\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029])$/.test(text)) parts.pop();
  return parts;
}

const pyStrip = (s: string) => s.replace(/^[\s\x1c-\x1f]+|[\s\x1c-\x1f]+$/gu, "");
const pySplit = (s: string) => s.split(/[\s\x1c-\x1f]+/u).filter(Boolean);
/** Python-style slice (UTF-16 units; only differs from python for astral characters, and snippets are not cross-checked). */
function pySlice(s: string, start: number, end: number): string {
  return s.slice(Math.max(0, start), end);
}

function isTitleCase(text: string): boolean {
  const words = text.match(/[A-Za-z][\p{L}\p{N}_'-]*/gu) ?? [];
  if (words.length < 3) return false;
  const content = words.slice(1).filter((w) => !SMALL_WORDS.has(w.toLowerCase()));
  return content.length >= 2 && content.every((w) => /[A-Z]/.test(w[0]!));
}

/** check_tells.sentences(): collapse whitespace, split after . ! ?, keep sentences of 2+ words. */
export function pySentences(text: string): string[] {
  const flat = text.replace(/[\s\x1c-\x1f]+/gu, " ");
  return flat.split(/(?<=[.!?])[\s\x1c-\x1f]+/u).filter((s) => pySplit(s).length >= 2);
}

function mean(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
function pstdev(xs: number[]) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** Same flags, in the same order, as check_tells.scan(). */
export function scanTells(text: string): { flags: TellFlag[]; stats: RhythmStats | null } {
  const flags: TellFlag[] = [];
  const lines = splitLines(text);
  const add = (kind: string, line: number, snippet: string) => flags.push({ kind, line, snippet: Array.from(pyStrip(snippet)).slice(0, 120).join("") });

  lines.forEach((line, idx) => {
    const i = idx + 1;
    if (!pyStrip(line)) return;
    if (EM_DASH.test(line)) add("EM DASH (banned)", i, line);
    if (CURLY.test(line)) add("curly quotes/apostrophes", i, line);
    if (BOLD_LABEL_BULLET.test(line)) add("bold-label bullet", i, line);
    if (EMOJI.test(line)) add("emoji", i, line);
    const m = HEADING.exec(line);
    if (m && isTitleCase(m[1]!)) add("Title Case heading", i, line);
    if (line.split("**").length - 1 >= 4) add("heavy bold", i, line);
    for (const [w, re] of WORD_RES) {
      for (const mm of line.matchAll(re)) add(`AI vocabulary: '${w}'`, i, pySlice(line, mm.index! - 30, mm.index! + mm[0].length + 30));
    }
    for (const mm of line.matchAll(KEY_ADJ)) add("AI vocabulary: 'key' (adjective)", i, mm[0]);
    for (const mm of line.matchAll(LANDSCAPE_ABSTRACT)) add("AI vocabulary: 'landscape' (abstract)", i, mm[0]);
    for (const [kind, res] of PHRASE_RES) {
      for (const re of res) {
        for (const mm of line.matchAll(re)) add(kind, i, pySlice(line, mm.index! - 20, mm.index! + mm[0].length + 20));
      }
    }
    for (const mm of line.matchAll(TRAILING_ING)) add("trailing -ing analysis", i, mm[0]);
    for (const mm of line.matchAll(TRIAD)) add("possible triad (rule of three)", i, mm[0]);
  });

  // rhythm checks across the whole text
  const sents = pySentences(text);
  let stats: RhythmStats | null = null;
  if (sents.length >= 5) {
    const lengths = sents.map((s) => pySplit(s).length);
    const inBand = lengths.filter((n) => n >= 8 && n <= 20).length / lengths.length;
    const sd = pstdev(lengths);
    stats = { sentences: lengths.length, mean_len: round(mean(lengths), 1), stdev_len: round(sd, 1), share_8_to_20: round(inBand, 2) };
    if (inBand >= 0.85 || sd < 4) add("uniform sentence length (vary it)", 0, JSON.stringify(stats));
    let shortRun = 0;
    for (const n of lengths) {
      shortRun = n <= 5 ? shortRun + 1 : 0;
      if (shortRun >= 2) {
        add("stacked short punchy lines", 0, "two or more sentences of 5 words or fewer in a row");
        break;
      }
    }
    const varied = (text.match(/[;:()]/g) ?? []).length;
    if (sents.length >= 8 && varied === 0) add("punctuation is only commas and periods (vary it)", 0, `${sents.length} sentences, no ; : or ()`);
  }

  // three bullets in a row at the same level
  let bulletRun = 0;
  lines.forEach((line, idx) => {
    const i = idx + 1;
    if (BULLET_LINE.test(line)) bulletRun += 1;
    else {
      if (bulletRun === 3) add("list of exactly three bullets (possible triad)", i - 1, "");
      bulletRun = 0;
    }
  });
  if (bulletRun === 3) add("list of exactly three bullets (possible triad)", lines.length, "");

  return { flags, stats };
}
