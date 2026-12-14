// Deterministic text fixes. `mechanicalFix` (quotes, dashes, spacing) runs on every draft in the real
// pipeline; `ruleBasedRevise` is the offline humanize pass used by the fake LLM.
import type { LengthLimit, LintFlag } from "@plug/core";
import { wordCount } from "@plug/core";

export function mechanicalFix(text: string): string {
  return text
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s*—\s*/g, ", ")
    .replace(/(?<=\S)\s(?:--|–|-)\s/g, ", ")
    .replace(/ /g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ ,/g, ",")
    .replace(/,\s*,/g, ",")
    .replace(/,\s*\./g, ".")
    .trim();
}

const SENT_SPLIT = /(?<=[.!?]["')]?)\s+(?=["'(]?[A-Z0-9])/;
export const sentencesOf = (text: string) => text.split(SENT_SPLIT).map((s) => s.trim()).filter(Boolean);

function fits(text: string, limit: LengthLimit | null | undefined): boolean {
  if (!limit) return true;
  if (limit.chars != null && text.length > limit.chars) return false;
  if (limit.words != null && wordCount(text) > limit.words) return false;
  return true;
}

/** Never over the limit: drop sentences from the end, then cut words from the last one. */
export function enforceLimit(text: string, limit: LengthLimit | null | undefined): string {
  if (fits(text, limit)) return text;
  const paras = text.split(/\n\s*\n/);
  const flat: Array<{ s: string; para: number }> = [];
  paras.forEach((p, i) => sentencesOf(p).forEach((s) => flat.push({ s, para: i })));
  const join = (items: typeof flat) => {
    const out: string[][] = [];
    for (const it of items) (out[it.para] ??= []).push(it.s);
    return out.filter(Boolean).map((x) => x.join(" ")).join("\n\n");
  };
  while (flat.length > 1 && !fits(join(flat), limit)) flat.pop();
  let out = join(flat);
  if (fits(out, limit)) return out;
  const words = out.split(/\s+/);
  while (words.length > 1 && !fits(words.join(" ") + ".", limit)) words.pop();
  out = words.join(" ").replace(/[,;:(\s]+$/, "");
  if (!/[.!?]$/.test(out)) out += ".";
  if (!fits(out, limit)) out = out.slice(0, Math.max(0, (limit?.chars ?? out.length) - 1)).trimEnd() + ".";
  return out;
}

const keepCase = (src: string, rep: string) => (src && /^[A-Z]/.test(src) && rep ? rep[0]!.toUpperCase() + rep.slice(1) : rep);

/** Plain replacements for catalog words and phrases. Order matters (longer phrases first). */
const REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bis a testament to\b/gi, "shows"], [/\ba testament to\b/gi, "a sign of"], [/\btestament\b/gi, "sign"],
  [/\bstands as\b/gi, "is"], [/\bstand as\b/gi, "are"], [/\bserves as\b/gi, "is"], [/\bserved as\b/gi, "was"], [/\bserve as\b/gi, "be"],
  [/\bfunctions as\b/gi, "is"], [/\boperates as\b/gi, "is"], [/\brefers to\b/gi, "means"], [/\bventured into\b/gi, "started"],
  [/\bplays? a (?:crucial|pivotal|vital|significant|key) role in\b/gi, "helps with"], [/\b(?:crucial|pivotal|vital|significant|key) (role|moment)\b/gi, "big $1"],
  [/\bturning point\b/gi, "change"], [/\bfocal point\b/gi, "center"], [/\bdeeply rooted\b/gi, "old"], [/\bsetting the stage\b/gi, "getting ready"],
  [/\b(?:evolving|changing|shifting|political|digital|competitive|business|media|cultural|educational|tech|startup)\s+landscape\b/gi, "market"],
  [/\bkey\s+(role|moment|factor|player|part|takeaway|insight|figure|component|aspect|driver|area|theme)(s?)\b/gi, "main $1$2"],
  [/\bcommitment to\b/gi, "focus on"], [/\bpassionate about\b/gi, "interested in"], [/\bin the heart of\b/gi, "in"],
  [/\bdiverse array of\b/gi, "range of"], [/\bgame[- ]changer\b/gi, "big change"], [/\bcutting[- ]edge\b/gi, "new"],
  [/\bseamlessly\b/gi, "smoothly"], [/\bseamless\b/gi, "smooth"], [/\btransformative\b/gi, "big"], [/\bprofound\b/gi, "deep"],
  [/\bgroundbreaking\b/gi, "new"], [/\brenowned\b/gi, "known"], [/\bnestled\b/gi, "set"], [/\bexemplif(?:ies|y)\b/gi, "shows"],
  [/\b(?:world[- ]class|esteemed|prestigious|industry[- ]leading|unparalleled|stellar|unwavering|best[- ]in[- ]class) /gi, ""],
  [/\bspearhead(ed|ing)?\b/gi, "led"], [/\butiliz(?:e|ed|ing)\b/gi, "used"], [/\bthrilled\b/gi, "glad"],
  [/\b(?:in )?(?:connection|association) (?:with|to)\b/gi, "with"], [/\bconnected (?:with|to)\b/gi, "linked to"], [/\b(?:particularly |widely )?associated with\b/gi, "part of"],
  [/\bnot only\b\s*/gi, ""], [/\bnot just\b\s*/gi, ""], [/\bnot merely\b\s*/gi, ""], [/\bnot simply\b\s*/gi, ""], [/\bmore than just\b/gi, "more than"],
  [/\binstead of simply\b/gi, "instead of"], [/\s*\brather than\b/gi, ", not"],
  [/\bworth noting\b/gi, "true"], [/\bin summary,?\s*/gi, ""], [/\bin conclusion,?\s*/gi, ""], [/^\s*overall,\s*/gim, ""], [/\bultimately,\s*/gi, ""],
  [/\bI am writing to\b/gi, "I want to"],
  // AI vocabulary
  [/\badditionally\b/gi, "also"], [/\bboasts\b/gi, "has"], [/\bboast\b/gi, "have"], [/\bbolstered\b/gi, "strengthened"], [/\bbolster\b/gi, "strengthen"],
  [/\bcrucial\b/gi, "important"], [/\bdelves\b/gi, "digs"], [/\bdelving\b/gi, "digging"], [/\bdelve\b/gi, "dig"], [/\bemphasi[sz]ing\b/gi, "stressing"],
  [/\benduring\b/gi, "lasting"], [/\bgarnered\b/gi, "got"], [/\bgarner\b/gi, "get"], [/\bintricacies\b/gi, "details"], [/\bintricate\b/gi, "detailed"],
  [/\binterplay\b/gi, "mix"], [/\bmeticulously\b/gi, "carefully"], [/\bmeticulous\b/gi, "careful"], [/\bpivotal\b/gi, "big"],
  [/\bunderscores\b/gi, "shows"], [/\bunderscoring\b/gi, "showing"], [/\bunderscore\b/gi, "show"], [/\btapestry\b/gi, "mix"],
  [/\bvaluable\b/gi, "useful"], [/\bvibrant\b/gi, "busy"], [/\baligns with\b/gi, "fits"], [/\baligned with\b/gi, "fit"], [/\balign with\b/gi, "fit"],
  [/\benhances\b/gi, "improves"], [/\benhancing\b/gi, "improving"], [/\benhanced\b/gi, "improved"], [/\benhance\b/gi, "improve"],
  [/\bfosters\b/gi, "builds"], [/\bfostering\b/gi, "building"], [/\bfostered\b/gi, "built"], [/\bfoster\b/gi, "build"],
  [/\bhighlights\b/gi, "shows"], [/\bhighlighting\b/gi, "showing"], [/\bhighlighted\b/gi, "showed"], [/\bhighlight\b/gi, "show"],
  [/\bshowcases\b/gi, "shows"], [/\bshowcasing\b/gi, "showing"], [/\bshowcased\b/gi, "showed"], [/\bshowcase\b/gi, "show"],
  [/\brobust\b/gi, "solid"], [/\bdeep dive\b/gi, "close look"], [/\bchallenges\b/gi, "problems"], [/\bchallenge\b/gi, "problem"],
  [/\bclearer\b/gi, "easier to follow"], [/\bdependable\b/gi, "reliable"], [/\bechoed\b/gi, "repeated"], [/\bechoes\b/gi, "repeats"],
  [/\bleveraging\b/gi, "using"], [/\bleveraged\b/gi, "used"], [/\bleverage\b/gi, "use"], [/\bmatters\b/gi, "counts"],
  [/\bmultifaceted\b/gi, "varied"], [/\bpractical\b/gi, "hands-on"], [/\bprioritizing\b/gi, "focusing on"], [/\bprioritized\b/gi, "focused on"],
  [/\bprioritize\b/gi, "focus on"], [/\bquietly\s*/gi, ""], [/\bsteadily\b/gi, "gradually"], [/\bsteady\b/gi, "regular"],
  [/\buniversally\b/gi, "widely"], [/\bcausal\b/gi, "direct"], [/\bempirical\b/gi, "data-based"], [/\bcorrelate\b/gi, "connect"],
];

const TRIAD = /\b([\w'-]+(?:\s[\w'-]+){0,3}),\s+([\w'-]+(?:\s[\w'-]+){0,3}),\s+(and|or)\s+([\w'-]+)/gi;
const TRAILING_ING = /,\s+(?:thereby\s+|thus\s+)?(?:highlighting|underscoring|emphasizing|ensuring|reflecting|symbolizing|contributing|cultivating|fostering|encompassing|enhancing|showcasing|demonstrating|solidifying|cementing|paving|signaling|illustrating|marking|shaping|reinforcing)\b[^.!?]*([.!?])/gi;
const DROP_SENTENCE_RULES = new Set(["chatbot_residue", "placeholder", "source_hedging", "customer_service", "weasel_attribution", "challenges_formula", "notability", "generic_opener", "summary_closer"]);

function joinShortest(text: string, maxLen = 30): string {
  const s = sentencesOf(text);
  if (s.length < 2) return text;
  let best = -1;
  let bestLen = Infinity;
  for (let i = 0; i + 1 < s.length; i++) {
    const len = s[i]!.split(/\s+/).length + s[i + 1]!.split(/\s+/).length;
    if (len < bestLen && len <= maxLen) {
      best = i;
      bestLen = len;
    }
  }
  if (best < 0) return text;
  const a = s[best]!.replace(/[.!?]$/, "");
  const b = s[best + 1]!;
  const b2 = /^(?:I\b|I'|[A-Z]{2})/.test(b) ? b : b[0]!.toLowerCase() + b.slice(1);
  s.splice(best, 2, `${a}; ${b2}`);
  return s.join(" ");
}

/** Offline humanize pass: rewrite only what the flags point at. */
export function ruleBasedRevise(text: string, flags: Array<Pick<LintFlag, "rule" | "snippet" | "message">>, opts: { contractions?: boolean } = {}): string {
  let out = mechanicalFix(text);
  const rules = new Set(flags.map((f) => f.rule));
  out = out.replace(TRAILING_ING, "$1");
  for (const [re, rep] of REPLACEMENTS) {
    out = out.replace(re, (...args: unknown[]) => {
      const m = args[0] as string;
      const groups = args.slice(1).filter((g): g is string => typeof g === "string" || g === undefined).slice(0, 9) as Array<string | undefined>;
      return keepCase(m, rep.replace(/\$(\d)/g, (_x, d: string) => groups[Number(d) - 1] ?? ""));
    });
  }
  out = out.replace(TRIAD, (_m, a: string, b: string, conj: string, c: string) => `${a} ${conj} ${b} (${conj === "or" ? "or" : "plus"} ${c})`);
  // Sentences that are pure residue go.
  const dropSnippets = flags.filter((f) => DROP_SENTENCE_RULES.has(f.rule) && f.snippet).map((f) => f.snippet!.toLowerCase());
  if (dropSnippets.length) {
    const kept = sentencesOf(out).filter((s) => !dropSnippets.some((d) => s.toLowerCase().includes(d.slice(0, 25).trim()) || d.includes(s.toLowerCase().slice(0, 25))));
    if (kept.length) out = kept.join(" ");
  }
  if (rules.has("stacked_short") || rules.has("uniform_rhythm") || rules.has("punctuation_variety")) out = joinShortest(out);
  if (opts.contractions === true) out = contract(out);
  if (opts.contractions === false) out = expand(out);
  return mechanicalFix(out.replace(/\s{2,}/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")"));
}

const CONTRACT: Array<[RegExp, string]> = [
  [/\bI am\b/g, "I'm"], [/\bI have (?=been|done|had|learned|worked|tried|started|spent|used|built|seen|wanted|always|never)/g, "I've "],
  [/\bI would\b/g, "I'd"], [/\bdo not\b/g, "don't"], [/\bdid not\b/g, "didn't"], [/\bThat is\b/g, "That's"], [/\bthat is\b/g, "that's"],
];
const EXPAND: Array<[RegExp, string]> = [
  [/\bI'm\b/g, "I am"], [/\bI've\b/g, "I have"], [/\bI'd\b/g, "I would"], [/\bdon't\b/g, "do not"], [/\bdidn't\b/g, "did not"],
  [/\bThat's\b/g, "That is"], [/\bthat's\b/g, "that is"], [/\bIt's\b/g, "It is"], [/\bit's\b/g, "it is"], [/\bcan't\b/g, "cannot"],
];
export const contract = (s: string) => CONTRACT.reduce((t, [re, rep]) => t.replace(re, rep), s);
export const expand = (s: string) => EXPAND.reduce((t, [re, rep]) => t.replace(re, rep), s);
