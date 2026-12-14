// Fact checker (docs/04 §5). Claims come from an LLM split with a strict schema; matching against the
// student's records is deterministic: numbers, dates, titles, org names and skills must appear exactly.
import { z } from "zod/v4";
import { getLlm, type DraftedAnswer, type LlmClient, type CostMeter, type StudentContext } from "@plug/core";
import { studentRecords, type RecordEntry } from "./records";
import { CLAIMS_SYSTEM, claimsPrompt } from "./prompts";
import { contentWords } from "./evidence";

export const ClaimsSchema = z.object({ claims: z.array(z.object({ claim: z.string() })) });

export interface FactCheckOptions {
  /** approved answers from the answer bank (they count as records) */
  approvedAnswers?: string[];
  meter?: CostMeter;
}

const CAP_STOP = new Set(
  "i i'm i've i'd i'll a an the my our we it this that these those at in on of for to and but so or as when while after before during since then there here what why how who because if with by from into each every one two my your his her their its also just next now one first last some most many much more ever even still yes no".split(" "),
);
const MONTHS = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|spring|summer|fall|autumn|winter)$/i;
const ALWAYS_OK = new Set(["us", "u.s", "usa", "english", "ok", "okay"]);
const TITLE_CLAIM = /\b(?:as|was|am|became|become|named|elected|appointed|served as|serve as|i'm|work(?:ed)? as)\s+(?:the\s+|a\s+|an\s+|our\s+|its\s+)?((?:co-?)?(?:president|vice president|vp|founder|captain|chair(?:man|woman|person)?|director|head|ceo|cto|coo|cfo|manager|treasurer|secretary|editor(?:-in-chief)?|lead|analyst|intern|associate|officer|coordinator|organizer|leader))\b/gi;
const SKILLS = ["python", "java", "javascript", "typescript", "sql", "excel", "vba", "tableau", "power bi", "r", "c\\+\\+", "c#", "matlab", "stata", "react", "bloomberg", "capital iq", "factset", "financial modeling", "dcf", "lbo", "machine learning", "pandas", "spanish", "mandarin", "french", "arabic", "german", "korean", "japanese", "hindi", "portuguese"];
const SKILL_RE = new RegExp(`(?<![\\w])(${SKILLS.join("|")})(?![\\w+#])`, "gi");
/** Outcomes and honors must be in the records word for word. */
const OUTCOME_RE = /\b(championships?|champions?|award(?:ed)?|prizes?|first place|second place|third place|winners?|finalists?|semifinalists?|scholarships?|fellowships?|published|patents?|promoted|promotion|valedictorian|dean's list|honor roll|medals?|trophy|scholar|olympiad|all-american|captained)\b/gi;
const NUMBER_RE = /\$?\d+(?:[.,]\d+)*%?/g;

const norm = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');

function numbersIn(s: string): string[] {
  return (s.match(NUMBER_RE) ?? []).map((n) => {
    const v = n.replace(/[$,%]/g, "");
    const f = Number(v);
    return Number.isFinite(f) ? String(f) : v;
  });
}

interface Corpus {
  records: RecordEntry[];
  numbers: Set<string>;
  lower: string;
}

function buildCorpus(records: RecordEntry[]): Corpus {
  const numbers = new Set<string>();
  for (const r of records) for (const n of numbersIn(r.text)) numbers.add(n);
  return { records, numbers, lower: records.map((r) => norm(r.text)).join("\n") };
}

function wordInCorpus(word: string, c: Corpus): boolean {
  const w = norm(word).replace(/'s$/, "");
  if (!w) return true;
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${esc}`, "i").test(c.lower);
}

/** Proper nouns: capitalized words that are not the first word of a sentence, clause, quote or parenthetical. */
function properNouns(claim: string): string[] {
  const out: string[] = [];
  const re = /[A-Za-z][A-Za-z0-9&'’.-]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(claim))) {
    const word = m[0].replace(/[.'’-]+$/, "");
    if (!/^[A-Z]/.test(word)) continue;
    const before = claim.slice(0, m.index).trimEnd();
    if (!before || /[.!?:;("“\[—-]$/.test(before)) continue;
    const low = word.toLowerCase().replace(/[’]/g, "'");
    if (CAP_STOP.has(low) || MONTHS.test(low) || ALWAYS_OK.has(low.replace(/\.$/, ""))) continue;
    out.push(word);
  }
  return out;
}

export interface ClaimCheck {
  claim: string;
  label: "supported" | "paraphrase" | "unsupported";
  source?: string;
  missing: string[];
}

export function checkClaim(claim: string, corpus: Corpus): ClaimCheck {
  const missing: string[] = [];
  for (const n of numbersIn(claim)) if (!corpus.numbers.has(n)) missing.push(n);
  for (const w of properNouns(claim)) if (!wordInCorpus(w, corpus)) missing.push(w);
  for (const m of claim.matchAll(TITLE_CLAIM)) {
    const title = m[1]!;
    if (!wordInCorpus(title, corpus)) missing.push(title);
  }
  for (const m of claim.matchAll(OUTCOME_RE)) {
    if (!wordInCorpus(m[1]!.replace(/s$/, ""), corpus)) missing.push(m[1]!);
  }
  for (const m of claim.matchAll(SKILL_RE)) {
    if (!wordInCorpus(m[1]!, corpus)) missing.push(m[1]!);
  }
  // best matching record, for the source pointer and the supported/paraphrase label
  const cw = new Set(contentWords(claim));
  let best: { source: string; score: number } | null = null;
  const parents = new Map(corpus.records.map((r) => [r.source, r.text]));
  for (const r of corpus.records) {
    // a bullet is read together with its entry (org, title), so "At Golden Bear Coffee I ran..." matches the bullet
    const parent = r.source.includes(".bullets[") ? parents.get(r.source.slice(0, r.source.indexOf(".bullets["))) ?? "" : "";
    const rw = new Set(contentWords(`${r.text} ${parent}`));
    if (!cw.size || !rw.size) continue;
    let hit = 0;
    for (const w of cw) if (rw.has(w)) hit++;
    const score = hit / cw.size;
    if (!best || score > best.score) best = { source: r.source, score };
  }
  const uniqueMissing = [...new Set(missing)];
  if (uniqueMissing.length) return { claim, label: "unsupported", missing: uniqueMissing, ...(best && best.score > 0 ? { source: best.source } : {}) };
  if (best && best.score >= 0.6) return { claim, label: "supported", source: best.source, missing: [] };
  return { claim, label: "paraphrase", missing: [], ...(best && best.score >= 0.25 ? { source: best.source } : {}) };
}

/** Deterministic fallback claim split: sentences, then clauses joined by ";". */
export function splitClaims(answer: string): string[] {
  return answer
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?]["')]?)\s+|;\s+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s));
}

export interface DetailedFactCheck {
  ok: boolean;
  unsupported: string[];
  claims: ClaimCheck[];
}

export async function factCheckDetailed(
  answer: string,
  ctx: StudentContext,
  firmFacts: Array<{ fact: string; url: string }>,
  llm?: LlmClient,
  opts: FactCheckOptions = {},
): Promise<DetailedFactCheck> {
  if (!answer.trim()) return { ok: true, unsupported: [], claims: [] };
  const client = llm ?? getLlm();
  const res = await client.json({
    task: "humanizer.claims",
    tier: "fast",
    system: CLAIMS_SYSTEM,
    cacheSystem: true,
    prompt: claimsPrompt(answer),
    schema: ClaimsSchema,
    maxTokens: 2000,
    input: { answer },
  });
  opts.meter?.add(res.usage);
  const records: RecordEntry[] = [
    ...studentRecords(ctx),
    ...firmFacts.map((f, i) => ({ source: `firm:${f.url}#${i}`, text: f.fact })),
    ...(opts.approvedAnswers ?? []).map((a, i) => ({ source: `answerBank[${i}]`, text: a })),
  ];
  const corpus = buildCorpus(records);
  const claims = res.data.claims.map((c) => checkClaim(c.claim, corpus));
  const unsupported = claims.filter((c) => c.label === "unsupported").map((c) => c.claim);
  return { ok: unsupported.length === 0, unsupported, claims };
}

export function publicFactCheck(d: DetailedFactCheck): DraftedAnswer["factCheck"] {
  return { ok: d.ok, unsupported: d.unsupported, claims: d.claims.map(({ claim, label, source }) => ({ claim, label, ...(source ? { source } : {}) })) };
}

export async function factCheck(
  answer: string,
  ctx: StudentContext,
  firmFacts: Array<{ fact: string; url: string }>,
  llm?: LlmClient,
  opts: FactCheckOptions = {},
): Promise<DraftedAnswer["factCheck"]> {
  return publicFactCheck(await factCheckDetailed(answer, ctx, firmFacts, llm, opts));
}

const SENTENCE_SPLIT = /(?<=[.!?]["')]?)\s+/;

/** Remove the sentences that carry unsupported claims (matched by claim text or by the unsupported token). */
export function removeClaims(answer: string, checks: ClaimCheck[]): string {
  const bad = checks.filter((c) => c.label === "unsupported");
  if (!bad.length) return answer;
  const tokens = bad.flatMap((c) => c.missing).map(norm);
  const texts = bad.map((c) => norm(c.claim));
  const kept = answer
    .replace(/\s+/g, " ")
    .split(SENTENCE_SPLIT)
    .filter((s) => {
      const n = norm(s);
      if (texts.some((t) => n.includes(t) || t.includes(n))) return false;
      return !tokens.some((t) => new RegExp(`(?<![a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(n));
    });
  return kept.join(" ").trim();
}
