// Firm facts (docs/04 §1 step 4): 1 or 2 sentences from the posting itself or the firm's own program page,
// each with its URL. Never from model memory.
import type { Program, QuestionType } from "@plug/core";
import { scanTells } from "./tells";
import { contentWords } from "./evidence";

export interface FirmFact {
  fact: string;
  url: string;
}

const USEFUL = /\b(?:program|students?|analysts?|interns?|weeks?|days?|teams?|rotat\w*|mentor\w*|train\w*|clients?|desk|division|group|office|workshops?|projects?|sessions?|case|learn|work(?:s|ing)? (?:on|with|alongside))\b/i;
const BOILERPLATE = /\b(?:equal opportunity|eeo|accommodation|disabilit|apply now|click|cookie|privacy|benefits include|salary range|compensation|pay range|e-verify|background check|all qualified applicants|we do not sponsor|sponsorship|authorized to work|location:|posted)\b/i;

function sentences(text: string): string[] {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function firmFactCount(type: QuestionType): number {
  if (type === "why_firm") return 2;
  if (type === "why_role") return 1;
  return 0;
}

export function extractFirmFacts(program: Program, firmPage: { url: string; text: string } | null | undefined, type: QuestionType, question: string, max = firmFactCount(type)): FirmFact[] {
  if (max <= 0) return [];
  const qWords = new Set([...contentWords(question), ...contentWords(program.title)]);
  const cands: Array<FirmFact & { score: number; i: number }> = [];
  const add = (text: string | null | undefined, url: string, bonus: number) => {
    if (!text) return;
    for (const s of sentences(text)) {
      const wc = s.split(/\s+/).length;
      if (wc < 5 || wc > 40 || BOILERPLATE.test(s) || /[\[\]{}|]/.test(s)) continue;
      let score = bonus;
      if (USEFUL.test(s)) score += 2;
      if (/\d/.test(s)) score += 0.5;
      for (const w of contentWords(s)) if (qWords.has(w)) score += 0.5;
      score -= scanTells(s).flags.length * 3; // marketing copy full of tells is a bad thing to quote
      cands.push({ fact: s, url, score, i: cands.length });
    }
  };
  add(program.description, program.applyUrl, 1);
  if (firmPage) add(firmPage.text, firmPage.url, 0.5);
  cands.sort((a, b) => b.score - a.score || a.i - b.i);
  const out: FirmFact[] = [];
  for (const c of cands) {
    if (out.length >= max) break;
    if (out.some((o) => o.fact === c.fact)) continue;
    out.push({ fact: c.fact, url: c.url });
  }
  return out;
}

/** The posting's identity: firm name and exact program title, citing the apply URL. */
export function identityFacts(program: Program): FirmFact[] {
  return [{ fact: `${program.firmName} ${program.title}`, url: program.applyUrl }];
}
