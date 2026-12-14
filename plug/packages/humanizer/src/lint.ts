// The humanizer linter: every rule from tools/check_tells.py (via tells.ts) plus the product rules in
// docs/04 §6, each with a severity. Hard flags block auto-submit; soft flags are auto-fixed then queued.
import type { LengthLimit, LintFlag, LintReport } from "@plug/core";
import { LIMITS, normalizeFirm, wordCount } from "@plug/core";
import { scanTells, splitLines, PHRASES } from "./tells";

export { scanTells } from "./tells";
export type { TellFlag } from "./tells";

export interface LintOptions {
  limit?: LengthLimit;
  firmName?: string;
  programTitle?: string;
  personalRules?: string[];
  strict?: boolean;
  /** last submitted answers, for sameness */
  history?: string[];
  /**
   * Extension to the contract: text the answer may legitimately quote or name (the posting, the firm page,
   * the student's own records). Org or program names found here are never "wrong firm/program".
   */
  allowedText?: string;
}

export type { LintReport, LintFlag };

/** Map a check_tells kind to a stable rule id. */
export function ruleIdForKind(kind: string): string {
  if (kind.startsWith("AI vocabulary: 'key'")) return "key_adjective";
  if (kind.startsWith("AI vocabulary: 'landscape'")) return "abstract_landscape";
  if (kind.startsWith("AI vocabulary")) return "ai_vocabulary";
  const map: Record<string, string> = {
    "EM DASH (banned)": "em_dash",
    "curly quotes/apostrophes": "curly_quotes",
    "bold-label bullet": "bold_label_bullet",
    emoji: "emoji",
    "Title Case heading": "title_case_heading",
    "heavy bold": "heavy_bold",
    "significance/legacy inflation": "significance_inflation",
    "notability / media name-dropping": "notability",
    "promotional tone": "promotional",
    "vague association": "vague_association",
    "weasel attribution": "weasel_attribution",
    "challenges/future formula": "challenges_formula",
    "copula avoidance": "copula_avoidance",
    "negative parallelism": "negative_parallelism",
    "chatbot residue": "chatbot_residue",
    "source-hedging disclaimer": "source_hedging",
    "didactic disclaimer / summary closer": "summary_closer",
    "customer-service register": "customer_service",
    placeholder: "placeholder",
    "trailing -ing analysis": "trailing_ing",
    "possible triad (rule of three)": "triad",
    "uniform sentence length (vary it)": "uniform_rhythm",
    "stacked short punchy lines": "stacked_short",
    "punctuation is only commas and periods (vary it)": "punctuation_variety",
    "list of exactly three bullets (possible triad)": "three_bullets",
  };
  return map[kind] ?? kind.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

// ---------- product rule data ----------

const EXTRA_CHATBOT = [
  /^\s*(?:certainly|absolutely|sure)[,!.]/i,
  /\bas an ai\b/i,
  /\bas a (?:large )?language model\b/i,
  /\bas of my last (?:knowledge )?update\b/i,
  /\bi hope this helps\b/i,
  /\bhere(?:'s| is) (?:your|the|my) (?:answer|response|draft|essay)\b/i,
];
/** "here is a" can be ordinary prose ("here is a project I built"); everything else in the category is residue. */
const SOFT_CHATBOT_SNIPPETS = [/\bhere is a\b/i];

const EXTRA_PLACEHOLDERS = [
  /\[[^\]\n]{1,40}\]/,
  /\{\{[^}]*\}\}/,
  /\b(?:TODO|TBD|FIXME|XXX)\b/,
  /\blorem ipsum\b/i,
  /<(?:company|firm|name|program)[^>]*>/i,
];

const GENERIC_OPENERS = [
  /^(?:ever since i was (?:young|a child|little|a kid))/i,
  /^in today's (?:fast-paced|ever-changing|modern|competitive|rapidly changing)\b/i,
  /^from a young age\b/i,
  /^(?:for )?as long as i can remember\b/i,
  /^since i was (?:young|a child|little|a kid)\b/i,
  /^i have always been (?:passionate|fascinated|interested|drawn)\b/i,
  /^(?:growing up|throughout my life),? i (?:have )?always\b/i,
  /^my name is\b/i,
  /^in an (?:ever-changing|increasingly)\b/i,
];

const EXTRA_PROMO = [
  /\bpassionate about\b/i, /\bworld[- ]class\b/i, /\besteemed\b/i, /\bprestigious\b/i, /\bindustry[- ]leading\b/i,
  /\bdream (?:company|firm|job|role)\b/i, /\bunparalleled\b/i, /\bsecond to none\b/i, /\bbest[- ]in[- ]class\b/i,
  /\bthrilled\b/i, /\bhonou?red to\b/i, /\bstellar\b/i, /\bunwavering\b/i, /\bspearhead(?:ed|ing)?\b/i, /\butiliz(?:e|ed|ing)\b/i,
];

/** Firms students apply to most; groups are aliases of one firm. Matched case-sensitively. */
export const KNOWN_FIRMS: string[][] = [
  ["Goldman Sachs", "Goldman"], ["Morgan Stanley"], ["J.P. Morgan", "JPMorgan", "JP Morgan", "JPMorgan Chase"],
  ["Bank of America", "BofA"], ["Citi", "Citigroup", "Citibank"], ["Wells Fargo"], ["Barclays"], ["UBS"],
  ["Deutsche Bank"], ["Credit Suisse"], ["Evercore"], ["Lazard"], ["Moelis"], ["Centerview"], ["PJT Partners", "PJT"],
  ["Jefferies"], ["Houlihan Lokey"], ["Guggenheim"], ["Perella Weinberg"], ["RBC"], ["BNP Paribas"], ["HSBC"],
  ["BlackRock"], ["Blackstone"], ["KKR"], ["Carlyle"], ["Apollo"], ["Bain Capital"], ["Citadel"], ["Jane Street"],
  ["Two Sigma"], ["Hudson River Trading"], ["D. E. Shaw", "D.E. Shaw", "DE Shaw"], ["Point72"], ["Millennium"],
  ["Bridgewater"], ["Fidelity"], ["Vanguard"], ["Charles Schwab", "Schwab"],
  ["McKinsey", "McKinsey & Company"], ["Bain & Company", "Bain"], ["Boston Consulting Group", "BCG"], ["Deloitte"],
  ["PwC", "PricewaterhouseCoopers"], ["EY", "Ernst & Young"], ["KPMG"], ["Accenture"], ["Oliver Wyman"], ["L.E.K."],
  ["Google", "Alphabet"], ["Meta", "Facebook"], ["Amazon"], ["Microsoft"], ["Apple"], ["Netflix"], ["Stripe"],
  ["Salesforce"], ["Nvidia", "NVIDIA"], ["Uber"], ["Airbnb"], ["Palantir"], ["Databricks"], ["Snowflake"], ["Adobe"],
];

const ORG_SUFFIX = /\b((?:[A-Z][A-Za-z&'-]*[ \t]+){1,3}(?:Capital|Partners|Securities|Advisors|Advisory|Bank|Consulting|Technologies|Labs|Holdings|Investments|Management))\b/g;
const PROGRAM_NAME = /\b((?:[A-Z0-9][\w&'-]*[ \t]+){1,6}(?:Program|Programme|Internship|Fellowship|Academy|Scholarship|Insight Days?|Series))\b/g;
const LEADING_FILLER = /^(?:The|This|That|Your|Our|My|A|An|Its|Their|Each|Every|Why|What|How|In|At|For|During|Through|About|And|But|So|Also|Then|I|We)\s+/;

function containsCi(hay: string, needle: string) {
  return hay.toLowerCase().includes(needle.toLowerCase());
}

function firmGroupFor(firmName: string): string[] | null {
  const n = normalizeFirm(firmName);
  return KNOWN_FIRMS.find((g) => g.some((a) => normalizeFirm(a) === n || (normalizeFirm(a).length > 3 && n.includes(normalizeFirm(a))))) ?? null;
}

// ---------- personal rules ----------

export interface ParsedRule {
  rule: string;
  /** a check_tells rule id this personal rule escalates, or a literal phrase to ban */
  kind: "tell" | "phrase" | "char";
  value: string;
}

const RULE_ALIASES: Array<[RegExp, string]> = [
  [/em[- ]?dash/i, "em_dash"],
  [/(?:lists? of three|triads?|rule of three|three[- ]item)/i, "triad"],
  [/not x but y|negative parallel|"not x, but y"|not \.\.\. but|contrasts?/i, "negative_parallelism"],
  [/(?:punchy|one[- ]liners|short punchy|stacked)/i, "stacked_short"],
  [/emoji/i, "emoji"],
  [/curly quotes?/i, "curly_quotes"],
  [/title case/i, "title_case_heading"],
  [/bold/i, "heavy_bold"],
];

/** Parse simple personal rules: "no em dashes", "never say passionate", "don't use 'leverage'", "avoid exclamation points". */
export function parsePersonalRule(rule: string): ParsedRule | null {
  const r = rule.trim();
  if (!r) return null;
  for (const [re, id] of RULE_ALIASES) if (re.test(r)) return { rule: r, kind: "tell", value: id };
  if (/exclamation/i.test(r)) return { rule: r, kind: "char", value: "!" };
  if (/semicolon/i.test(r)) return { rule: r, kind: "char", value: ";" };
  const m = /^(?:never|don't|do not|no|avoid|stop)\s+(?:(?:say|use|write|saying|using|writing)\s+)?(?:the\s+(?:word|phrase)\s+)?(.+?)\.?$/i.exec(r);
  if (!m) return null;
  const phrase = m[1]!.trim().replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  if (!phrase) return null;
  return { rule: r, kind: "phrase", value: phrase };
}

function phraseRegex(phrase: string): RegExp {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  // "passionate" also catches "passionately"; multi-word phrases match exactly.
  const tail = /\s/.test(phrase) ? "\\b" : "\\w*\\b";
  return new RegExp(`\\b${esc}${tail}`, "gi");
}

// ---------- helpers ----------

export function trigrams(text: string): Set<string> {
  const toks = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + 2 < toks.length; i++) out.add(`${toks[i]} ${toks[i + 1]} ${toks[i + 2]}`);
  return out;
}

/** Share of the text's word 3-grams that also appear in `other`. */
export function ngramOverlap(text: string, other: string): number {
  const a = trigrams(text);
  if (!a.size) return 0;
  const b = trigrams(other);
  let n = 0;
  for (const g of a) if (b.has(g)) n++;
  return n / a.size;
}

export function overLimit(text: string, limit?: LengthLimit | null): string | null {
  if (!limit) return null;
  if (limit.chars != null && text.length > limit.chars) return `${text.length} characters, limit ${limit.chars}`;
  if (limit.words != null && wordCount(text) > limit.words) return `${wordCount(text)} words, limit ${limit.words}`;
  return null;
}

// ---------- lint ----------

export function lint(text: string, opts: LintOptions = {}): LintReport {
  const hard: LintFlag[] = [];
  const soft: LintFlag[] = [];
  const push = (severity: "hard" | "soft", rule: string, message: string, snippet?: string) =>
    (severity === "hard" ? hard : soft).push({ rule, severity, message, ...(snippet ? { snippet: snippet.slice(0, 160) } : {}) });

  const rules = (opts.personalRules ?? []).map(parsePersonalRule).filter((r): r is ParsedRule => !!r);
  const escalated = new Map<string, string>(); // tell rule id -> personal rule text
  for (const r of rules) if (r.kind === "tell") escalated.set(r.value, r.rule);
  if (opts.strict && !escalated.has("em_dash")) escalated.set("em_dash", "strict preset: no em dashes");

  // 1. Every check_tells rule.
  const { flags } = scanTells(text);
  for (const f of flags) {
    const id = ruleIdForKind(f.kind);
    const msg = f.kind + (f.line ? ` (line ${f.line})` : "");
    if (escalated.has(id)) {
      push("hard", id === "em_dash" && !rules.some((r) => r.value === "em_dash") ? "em_dash" : "personal_rule", `${f.kind}: breaks "${escalated.get(id)}"`, f.snippet);
    } else if (id === "placeholder") {
      push("hard", "placeholder", "Placeholder text left in the answer", f.snippet);
    } else if (id === "chatbot_residue") {
      const softOne = SOFT_CHATBOT_SNIPPETS.some((re) => re.test(f.snippet)) && !/here is a (?:polished|revised|rewritten|humanized|draft)/i.test(f.snippet);
      push(softOne ? "soft" : "hard", "chatbot_residue", "Chatbot residue", f.snippet);
    } else if (id === "source_hedging" && /as an ai|as of my last/i.test(f.snippet)) {
      push("hard", "chatbot_residue", "Chatbot residue", f.snippet);
    } else {
      push("soft", id, msg, f.snippet);
    }
  }
  const seen = (rule: string, snippet: string) => [...hard, ...soft].some((f) => f.rule === rule && f.snippet && snippet && f.snippet.includes(snippet));

  // 2. Length.
  const over = overLimit(text, opts.limit);
  if (over) push("hard", "length", `Over the length limit: ${over}`);

  // 3. Placeholders beyond the python list.
  for (const re of EXTRA_PLACEHOLDERS) {
    const m = re.exec(text);
    if (m && !seen("placeholder", m[0])) push("hard", "placeholder", "Placeholder text left in the answer", m[0]);
  }

  // 4. Chatbot residue beyond the python list.
  for (const line of splitLines(text)) {
    for (const re of EXTRA_CHATBOT) {
      const m = re.exec(line);
      if (m && !hard.some((f) => f.rule === "chatbot_residue" && f.snippet && f.snippet.toLowerCase().includes(m[0].trim().toLowerCase()))) {
        push("hard", "chatbot_residue", "Chatbot residue", m[0]);
      }
    }
  }

  // 5. Wrong firm or program name.
  const allowed = [opts.allowedText ?? "", opts.firmName ?? "", opts.programTitle ?? ""].join("\n");
  if (opts.firmName) {
    const own = firmGroupFor(opts.firmName);
    for (const group of KNOWN_FIRMS) {
      if (group === own) continue;
      for (const alias of group) {
        const re = new RegExp(`(?<![\\w.])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`);
        const m = re.exec(text);
        if (!m) continue;
        if (containsCi(opts.firmName, alias) || new RegExp(`(?<![\\w.])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(allowed)) continue;
        push("hard", "wrong_firm", `Names ${alias}, but this application is for ${opts.firmName}`, m[0]);
        break;
      }
    }
    for (const m of text.matchAll(ORG_SUFFIX)) {
      const name = m[1]!.replace(LEADING_FILLER, "").trim();
      if (name.split(/\s+/).length < 2) continue;
      if (containsCi(allowed, name)) continue;
      if (hard.some((f) => f.rule === "wrong_firm" && f.snippet && name.includes(f.snippet))) continue;
      push("hard", "wrong_firm", `Names ${name}, but this application is for ${opts.firmName}`, name);
    }
  }
  if (opts.programTitle) {
    for (const m of text.matchAll(PROGRAM_NAME)) {
      let name = m[1]!;
      while (LEADING_FILLER.test(name)) name = name.replace(LEADING_FILLER, "");
      name = name.trim();
      if (name.split(/\s+/).length < 2) continue;
      if (containsCi(allowed, name) || containsCi(name, opts.programTitle)) continue;
      push("hard", "wrong_program", `Calls the program "${name}", but it is "${opts.programTitle}"`, name);
    }
  }

  // 6. Personal rules (phrases and characters; tell-type rules were escalated above).
  for (const r of rules) {
    if (r.kind === "phrase") {
      const m = phraseRegex(r.value).exec(text);
      if (m) push("hard", "personal_rule", `Breaks your rule "${r.rule}"`, text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20));
    } else if (r.kind === "char" && text.includes(r.value)) {
      const i = text.indexOf(r.value);
      push("hard", "personal_rule", `Breaks your rule "${r.rule}"`, text.slice(Math.max(0, i - 30), i + 1));
    }
  }

  // 7. Soft product rules: promotional words, generic openers, sameness.
  for (const re of EXTRA_PROMO) {
    const m = re.exec(text);
    if (m && !seen("promotional", m[0])) push("soft", "promotional", "Promotional tone", text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20));
  }
  const first = text.trim();
  for (const re of GENERIC_OPENERS) {
    const m = re.exec(first);
    if (m) push("soft", "generic_opener", "Generic opener", m[0]);
  }
  for (const [i, prev] of (opts.history ?? []).slice(-LIMITS.sameness.lookback).entries()) {
    const o = ngramOverlap(text, prev);
    if (o > LIMITS.sameness.maxNgramOverlap) {
      push("soft", "sameness", `${Math.round(o * 100)}% of this answer's 3-word phrases repeat a recent answer (#${i + 1})`);
      break;
    }
  }

  return { hard, soft };
}

/** The phrases from check_tells, exposed for the fixer. */
export const TELL_PHRASES = PHRASES;
