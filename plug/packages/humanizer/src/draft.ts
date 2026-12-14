// The drafting pipeline for one application (docs/04 §1):
// classify -> answer bank -> evidence -> firm facts -> draft -> humanize -> fact check -> lint (fix x2) -> voice match.
import { z } from "zod/v4";
import {
  getLlm, LIMITS, type CostMeter, type DraftedAnswer, type LengthLimit, type LintFlag, type LintReport, type LlmClient,
  type Program, type QuestionType, type StudentContext, type VoiceProfile,
} from "@plug/core";
import { classifyQuestion, isEeoQuestion, isWorkAuthQuestion } from "./classify";
import { backgroundMaterial, contentWords, selectEvidence, type EvidenceFact, type HistoryItem } from "./evidence";
import { extractFirmFacts, identityFacts, type FirmFact } from "./firmfacts";
import { factCheckDetailed, publicFactCheck, removeClaims, type DetailedFactCheck } from "./factcheck";
import { enforceLimit, mechanicalFix } from "./fixes";
import { KNOWN_FIRMS, lint, type LintOptions } from "./lint";
import { ADAPT_SYSTEM, DRAFT_SYSTEM, REVISE_SYSTEM, adaptPrompt, draftPrompt, revisePrompt } from "./prompts";
import { cleanOrg, monthName, studentRecords } from "./records";
import { buildVoiceProfile, voiceMatch } from "./voice";
import type { DraftInput } from "./compose";
import type { AdaptInput, ReviseInput } from "./fake";

export const AnswerSchema = z.object({ answer: z.string() });
export const VOICE_MATCH_MIN = 0.5;
const ESSAY_TYPES: QuestionType[] = ["why_firm", "why_role", "about_you", "leadership", "teamwork", "challenge", "project", "diversity", "anything_else", "other"];

/** A drafted answer; `skip` means an optional field Plug has nothing for, which the caller should leave blank. */
export type DraftResult = DraftedAnswer & { skip?: boolean };

export interface QuestionInput {
  fieldId: string;
  label: string;
  maxLength?: number;
  required?: boolean;
}
export interface BankEntry {
  questionText: string;
  questionType: string | null;
  answerText: string;
  firmId: string | null;
}

interface Env {
  llm: LlmClient;
  meter?: CostMeter;
  ctx: StudentContext;
  program: Program;
  voice: VoiceProfile;
  firmPage: { url: string; text: string } | null;
  allowedText: string;
}

const CLASS_WORDS = ["freshman", "freshman", "sophomore", "junior", "senior", "senior"];

function mergeLimit(parsed: LengthLimit | null, maxLength?: number, given?: LengthLimit): LengthLimit | null {
  const l: LengthLimit = { ...(parsed ?? {}), ...(given ?? {}) };
  if (maxLength && maxLength > 0) l.chars = l.chars ? Math.min(l.chars, maxLength) : maxLength;
  return l.chars || l.words ? l : null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const emptyReport = (): LintReport => ({ hard: [], soft: [] });

function base(question: string, type: QuestionType): DraftedAnswer {
  return { question, questionType: type, answer: "", evidence: [], firmFacts: [], factCheck: { ok: true, unsupported: [], claims: [] }, lint: emptyReport(), voiceMatch: 0, queueReason: null };
}

// ---------- short factual fields: profile data only ----------

export type ShortFactual = { answer: string; source: string } | { queue: string };

function yearsOfExperience(ctx: StudentContext): number | null {
  const jobs = ctx.resume?.experience ?? [];
  if (!jobs.length) return 0;
  let months = 0;
  for (const j of jobs) {
    const s = /^(\d{4})(?:-(\d{2}))?/.exec(j.start ?? "");
    const e = /^(\d{4})(?:-(\d{2}))?/.exec(j.end ?? "");
    if (!s || !e) return null;
    months += (Number(e[1]) - Number(s[1])) * 12 + (Number(e[2] ?? 1) - Number(s[2] ?? 1));
  }
  return Math.max(0, Math.floor(months / 12));
}

export function answerShortFactual(label: string, ctx: StudentContext): ShortFactual {
  const q = label.toLowerCase();
  const p = ctx.profile;
  const missing = (what: string): ShortFactual => ({ queue: `Plug doesn't have your ${what} on file, so this one is yours to answer.` });

  if (isWorkAuthQuestion(label)) {
    const wa = ctx.workAuth;
    if (!wa) return { queue: "Work authorization questions are answered only from your settings, and they're empty. Add them, or answer this yourself." };
    if (/sponsor/.test(q)) {
      const futureAsked = /future|will you|now or|eventually|at any (?:point|time)|later/.test(q);
      const nowOnly = !futureAsked && /\bnow\b|currently|at this time|immediately|to begin|for this (?:role|position|internship)/.test(q);
      const needs = nowOnly ? wa.needsSponsorshipNow : wa.needsSponsorshipNow || wa.needsSponsorshipFuture;
      return { answer: needs ? "Yes" : "No", source: nowOnly ? "workAuth.needsSponsorshipNow" : "workAuth.needsSponsorshipNow|needsSponsorshipFuture" };
    }
    if (/visa (?:type|status)|what visa|which visa|type of visa/.test(q)) {
      return wa.visaType ? { answer: wa.visaType, source: "workAuth.visaType" } : { queue: "Your visa type isn't in your settings, so Plug won't guess. Answer this yourself." };
    }
    if (/citizen|permanent resident|green card|us person|u\.s\. person/.test(q) && !/authori[sz]ed|eligible|right to work/.test(q)) {
      const pr = /permanent resident|green card|us person|u\.s\. person/.test(q);
      const yes = wa.status === "us_citizen" || (pr && wa.status === "permanent_resident");
      return { answer: yes ? "Yes" : "No", source: "workAuth.status" };
    }
    if (/authori[sz]ed|eligible|legally|right to work/.test(q)) {
      if (wa.status === "us_citizen" || wa.status === "permanent_resident") return { answer: "Yes", source: "workAuth.status" };
      return { queue: "Whether you're authorized to work depends on your visa details, which Plug won't guess. Answer this yourself." };
    }
    return { queue: "This work authorization question doesn't map cleanly to your settings, so it's yours to answer." };
  }

  if (isEeoQuestion(label)) {
    const el = ctx.eligibility;
    const field = /gender|sex\b|transgender/.test(q) ? "gender" : /race|racial|ethnic|hispanic|latin/.test(q) ? "raceEthnicity" : /veteran/.test(q) ? "veteran" : /disab/.test(q) ? "disability" : /sexual orientation|lgbt/.test(q) ? "lgbtq" : null;
    if (!field) return missing("answer to this self-identification question");
    const mode = el?.eeoAnswerMode?.[field] ?? "decline";
    if (mode === "decline") return { answer: "I don't wish to answer", source: `eligibility.eeoAnswerMode.${field}` };
    const v = el?.[field];
    if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return missing(field);
    return { answer: Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v), source: `eligibility.${field}` };
  }

  if (/\bgpa\b|grade point/.test(q)) {
    if (p.gpaShareMode === "never") return { queue: "You set your GPA to never share. Answer this yourself if you want to include it." };
    if (p.gpa == null) return missing("GPA");
    return { answer: p.gpa.toFixed(2).replace(/0$/, ""), source: "profile.gpa" };
  }
  if (/years? of (?:\w+ )?experience|how many years/.test(q)) {
    const y = yearsOfExperience(ctx);
    return y == null ? missing("work dates") : { answer: String(y), source: "resume.experience" };
  }
  if (/graduat/.test(q)) {
    if (/year/.test(q) && !/date|month/.test(q)) return { answer: String(p.gradYear), source: "profile.gradYear" };
    return { answer: `${monthName(p.gradMonth) ?? ""} ${p.gradYear}`.trim(), source: "profile.gradMonth,gradYear" };
  }
  if (/class year|current year|year in school|class standing/.test(q)) return { answer: CLASS_WORDS[p.classYear]![0]!.toUpperCase() + CLASS_WORDS[p.classYear]!.slice(1), source: "profile.classYear" };
  if (/\bminor\b/.test(q)) return p.minors.length ? { answer: p.minors.join(", "), source: "profile.minors" } : missing("minor");
  if (/\bmajor\b|field of study|area of study/.test(q)) return p.majors.length ? { answer: p.majors.join(", "), source: "profile.majors" } : missing("major");
  if (/school|university|college/.test(q)) return { answer: p.school, source: "profile.school" };
  if (/linkedin/.test(q)) return p.links.linkedin ? { answer: p.links.linkedin, source: "profile.links.linkedin" } : missing("LinkedIn URL");
  if (/github/.test(q)) return p.links.github ? { answer: p.links.github, source: "profile.links.github" } : missing("GitHub URL");
  if (/website|portfolio/.test(q)) {
    const u = p.links.website ?? p.links.portfolio;
    return u ? { answer: u, source: "profile.links" } : missing("website");
  }
  if (/phone/.test(q)) return p.phone ? { answer: p.phone, source: "profile.phone" } : missing("phone number");
  if (/email/.test(q)) return { answer: p.email, source: "profile.email" };
  if (/^(?:legal |full )?name\b|full name/.test(q)) return { answer: `${p.firstName} ${p.lastName}`, source: "profile.name" };
  if (/first name/.test(q)) return { answer: p.firstName, source: "profile.firstName" };
  if (/last name/.test(q)) return { answer: p.lastName, source: "profile.lastName" };
  if (/preferred name/.test(q)) return { answer: p.preferredName || p.firstName, source: "profile.preferredName" };
  if (/relocat/.test(q)) return { answer: p.relocate ? "Yes" : "No", source: "profile.relocate" };
  if (/current (?:city|location)|where are you (?:located|based)/.test(q)) return p.locationCity ? { answer: p.locationCity, source: "profile.locationCity" } : missing("city");
  return missing("answer to this");
}

// ---------- answer bank ----------

const FIRM_TOKENS = new Set(KNOWN_FIRMS.flat().flatMap((n) => n.toLowerCase().split(/\s+/)));

function bankTokens(s: string, program: Program): string[] {
  const drop = new Set([...program.firmName.toLowerCase().split(/\s+/), ...FIRM_TOKENS]);
  // drop capitalized words mid-sentence too: firm and program names differ between otherwise identical questions
  const noNames = s.replace(/(?<=\S\s+)(?:[A-Z][\w&.'-]*\s*)+/g, " zzname ");
  return contentWords(noNames).map((w) => (drop.has(w) ? "zzname" : w));
}

export function questionSimilarity(a: string, b: string, program: Program): number {
  const ta = bankTokens(a, program);
  const tb = bankTokens(b, program);
  if (!ta.length || !tb.length) return 0;
  const fa = new Map<string, number>();
  const fb = new Map<string, number>();
  for (const t of ta) fa.set(t, (fa.get(t) ?? 0) + 1);
  for (const t of tb) fb.set(t, (fb.get(t) ?? 0) + 1);
  let dot = 0;
  for (const [t, c] of fa) dot += c * (fb.get(t) ?? 0);
  const na = Math.sqrt([...fa.values()].reduce((x, c) => x + c * c, 0));
  const nb = Math.sqrt([...fb.values()].reduce((x, c) => x + c * c, 0));
  return dot / (na * nb);
}

/** Lowercased content words with names removed, for exact "same question" matches like "How did you hear about us?". */
export function normalizeQuestion(s: string, program: Program): string {
  return bankTokens(s.replace(/\([^)]*\)/g, " "), program).filter((w) => w !== "zzname").join(" ");
}

export function findBankMatch(label: string, type: QuestionType | QuestionType[], bank: BankEntry[], program: Program): BankEntry | null {
  const types = Array.isArray(type) ? type : [type];
  const norm = normalizeQuestion(label, program);
  let best: { e: BankEntry; s: number } | null = null;
  for (const e of bank) {
    const t = (e.questionType ?? classifyQuestion(e.questionText).type) as QuestionType;
    if (!types.includes(t) || !e.answerText.trim()) continue;
    const s = norm && normalizeQuestion(e.questionText, program) === norm ? 1 : questionSimilarity(label, e.questionText, program);
    if (s >= LIMITS.answerBankSimilarity && (!best || s > best.s)) best = { e, s };
  }
  return best?.e ?? null;
}

/** Is this label a question or prompt (draft an answer), or a bare form field ("Current company", "Middle name")? */
export function isPromptLike(label: string): boolean {
  const l = label.trim();
  if (classifyQuestion(l).limit) return true;
  if (/\?\s*(?:\([^)]*\))?\s*\*?$/.test(l)) return true;
  if (/^(?:why|what|how|describe|tell|explain|share|discuss|please|list|walk|give|briefly|provide|write|imagine|if you|which|who|when|where|do you|are you|have you|is there|would|could|can|in (?:\d+|a few|one|two|three))\b/i.test(l)) return true;
  if (/\b(?:cover letter|essay|statement|additional information|anything else|comments?|summary|motivation|personal statement)\b/i.test(l)) return true;
  return l.split(/\s+/).length > 10;
}

/** Field answers that come straight from the records (never inferred). */
export function answerFromRecords(label: string, ctx: StudentContext): { answer: string; source: string } | null {
  const q = label.toLowerCase();
  const jobs = ctx.resume?.experience ?? [];
  const idx = jobs.findIndex((j) => !j.end || /present|current|now/i.test(j.end));
  if (/\b(?:current|present|most recent) (?:company|employer|organi[sz]ation)\b|^(?:company|employer)\s*\*?$/.test(q)) {
    return idx >= 0 ? { answer: cleanOrg(jobs[idx]!.org), source: `resume.experience[${idx}].org` } : null;
  }
  if (/\b(?:current|present|most recent) (?:title|role|position|job title)\b|^(?:job )?title\s*\*?$/.test(q)) {
    return idx >= 0 ? { answer: jobs[idx]!.title, source: `resume.experience[${idx}].title` } : null;
  }
  return null;
}

// ---------- LLM calls ----------

async function callDraft(env: Env, input: DraftInput, storyBank: VoiceProfile["storyBank"]): Promise<string> {
  const res = await env.llm.json({
    task: "humanizer.draft",
    tier: "strong",
    system: DRAFT_SYSTEM,
    cacheSystem: true,
    prompt: draftPrompt({
      question: input.question, questionType: input.questionType, limit: input.limit, firmName: input.firmName, programTitle: input.programTitle,
      evidence: input.evidence, firmFacts: input.firmFacts, storyBank, voice: env.voice, avoid: input.avoid, instruction: input.instruction, current: input.current,
    }),
    schema: AnswerSchema,
    maxTokens: 2000,
    input,
  });
  env.meter?.add(res.usage);
  return res.data.answer;
}

async function callRevise(env: Env, text: string, flags: LintFlag[], limit: LengthLimit | null, draftInput: DraftInput | null): Promise<string> {
  const input: ReviseInput = { text, flags, contractions: env.voice.punctuation.contractionRate >= 0.3, limit, draftInput };
  const res = await env.llm.json({
    task: "humanizer.revise",
    tier: "strong",
    system: REVISE_SYSTEM,
    cacheSystem: true,
    prompt: revisePrompt(text, flags, limit, env.voice),
    schema: AnswerSchema,
    maxTokens: 2000,
    input,
  });
  env.meter?.add(res.usage);
  return res.data.answer;
}

async function callAdapt(env: Env, answer: string, firmFacts: FirmFact[], limit: LengthLimit | null, lintOptions: LintOptions): Promise<string> {
  const input: AdaptInput = { answer, firmName: env.program.firmName, programTitle: env.program.title, limit, lintOptions };
  const res = await env.llm.json({
    task: "humanizer.adapt",
    tier: "strong",
    system: ADAPT_SYSTEM,
    cacheSystem: true,
    prompt: adaptPrompt(answer, env.program.firmName, env.program.title, firmFacts, limit),
    schema: AnswerSchema,
    maxTokens: 2000,
    input,
  });
  env.meter?.add(res.usage);
  return res.data.answer;
}

// ---------- polish: humanize -> fact check -> lint loop -> voice ----------

interface Polished {
  answer: string;
  fc: DetailedFactCheck;
  lint: LintReport;
  voiceMatch: number;
  queueReason: string | null;
}

const clean = (t: string, limit: LengthLimit | null) => enforceLimit(mechanicalFix(t), limit);

async function polish(
  env: Env,
  text0: string,
  o: { limit: LengthLimit | null; lintOptions: LintOptions; firmFacts: FirmFact[]; draftInput: DraftInput | null; approvedAnswers?: string[]; redraft?: (avoid: string[], stripped: string) => Promise<string> },
): Promise<Polished> {
  const fcOpts = { approvedAnswers: o.approvedAnswers, meter: env.meter };
  const allFirmFacts = [...o.firmFacts, ...identityFacts(env.program)];
  const check = (t: string) => factCheckDetailed(t, env.ctx, allFirmFacts, env.llm, fcOpts);
  let text = clean(text0, o.limit);

  // humanize pass: rewrite only what the linter or the voice comparison flagged
  let rep = lint(text, o.lintOptions);
  let vm = voiceMatch(text, env.voice);
  if (rep.soft.length || rep.hard.length || vm < VOICE_MATCH_MIN) {
    const flags = [...rep.hard, ...rep.soft];
    if (vm < VOICE_MATCH_MIN) flags.push({ rule: "voice_match", severity: "soft", message: `Voice match ${vm}; move rhythm and punctuation toward the student's profile` });
    text = clean(await callRevise(env, text, flags, o.limit, o.draftInput), o.limit);
  }

  // fact check; unsupported -> remove and redraft once
  let fc = await check(text);
  if (!fc.ok && o.redraft) {
    const stripped = removeClaims(text, fc.claims);
    const again = clean(await o.redraft(fc.unsupported, stripped), o.limit);
    const fc2 = await check(again);
    if (fc2.ok || fc2.unsupported.length <= fc.unsupported.length) [text, fc] = [again, fc2];
  }

  // lint; auto-fix soft (and fixable hard) flags up to two passes
  rep = lint(text, o.lintOptions);
  for (let pass = 0; pass < 2 && (rep.soft.length || rep.hard.length); pass++) {
    const candidate = clean(await callRevise(env, text, [...rep.hard, ...rep.soft], o.limit, o.draftInput), o.limit);
    if (candidate === text) break;
    const cfc = await check(candidate);
    if (!cfc.ok && fc.ok) break; // the revision invented something; keep the previous text
    const crep = lint(candidate, o.lintOptions);
    if (crep.hard.length * 100 + crep.soft.length > rep.hard.length * 100 + rep.soft.length) break;
    [text, fc, rep] = [candidate, cfc, crep];
  }
  vm = voiceMatch(text, env.voice);

  if (!fc.ok) {
    for (const c of fc.claims.filter((c) => c.label === "unsupported")) {
      rep.hard.unshift({ rule: "unsupported_claim", severity: "hard", message: `Not in your records: ${c.missing.join(", ")}`, snippet: c.claim });
    }
  }
  let queueReason: string | null = null;
  if (!text.trim()) queueReason = "Plug couldn't write this one from your records. It's yours to answer.";
  else if (!fc.ok) queueReason = `Plug couldn't verify this against your records: "${fc.unsupported[0]}". Check it or cut it.`;
  else if (rep.hard.length) queueReason = `Needs your eyes: ${rep.hard[0]!.message}.`;
  else if (rep.soft.length) queueReason = `Plug fixed what it could, but ${rep.soft.length} style flag${rep.soft.length > 1 ? "s" : ""} remain (${[...new Set(rep.soft.map((f) => f.rule))].join(", ")}).`;
  else if (vm < VOICE_MATCH_MIN) queueReason = `This doesn't sound enough like you yet (voice match ${vm}).`;
  return { answer: text, fc, lint: rep, voiceMatch: vm, queueReason };
}

// ---------- one question ----------

interface OneOptions {
  forceType?: QuestionType;
  forceLimit?: LengthLimit;
  instruction?: string;
  current?: string;
  variantOffset?: number;
  bank?: BankEntry[];
  history: HistoryItem[];
}

async function draftOne(env: Env, q: QuestionInput, o: OneOptions): Promise<DraftResult> {
  const { ctx, program, voice } = env;
  const cls = classifyQuestion(q.label);
  const type = o.forceType ?? cls.type;
  const limit = mergeLimit(cls.limit, q.maxLength, o.forceLimit);
  const out = base(q.label, type);

  if (type === "ai_usage") {
    return { ...out, queueReason: "This question asks about AI use. Plug never answers those, so it's yours to answer." };
  }
  // Bare form fields and short factual questions: profile and records first, then the answer bank, never a draft.
  const promptLike = isPromptLike(q.label);
  if (type === "short_factual" || !promptLike) {
    const short = (answer: string, source: string, fromBank = false): DraftResult => {
      const rep = lint(answer, { limit: limit ?? undefined });
      return {
        ...out, answer, evidence: [{ fact: fromBank ? q.label : answer, source }], lint: rep, voiceMatch: 1, ...(fromBank ? { fromBank: true } : {}),
        factCheck: { ok: true, unsupported: [], claims: [{ claim: answer, label: "supported", source }] },
        queueReason: rep.hard.length ? `Needs your eyes: ${rep.hard[0]!.message}.` : null,
      };
    };
    const r = answerShortFactual(q.label, ctx);
    if (!("queue" in r)) return short(r.answer, r.source);
    const rec = answerFromRecords(q.label, ctx);
    if (rec) return short(rec.answer, rec.source);
    // Work authorization, EEO and GPA come only from settings, never from a banked answer.
    const settingsOnly = isWorkAuthQuestion(q.label) || isEeoQuestion(q.label) || /\bgpa\b|grade point/i.test(q.label);
    if (!settingsOnly && o.bank?.length) {
      const hit = findBankMatch(q.label, promptLike ? ["short_factual"] : ["short_factual", type], o.bank, program);
      if (hit) return short(hit.answerText.trim(), "answerBank", true);
    }
    if (!promptLike && !q.required) return { ...out, skip: true, queueReason: null };
    if (!promptLike && type !== "short_factual") return { ...out, queueReason: `"${q.label}" is required and Plug doesn't have it in your records, so it's yours to fill in.` };
    return { ...out, queueReason: r.queue };
  }
  if (type === "diversity" && backgroundMaterial(ctx).length === 0) {
    return { ...out, queueReason: "This asks about your background. Plug only uses what you've written about yourself, and there's nothing on file yet, so this one is yours to answer." };
  }

  const history = o.history;
  const lintOptions: LintOptions = {
    limit: limit ?? undefined, firmName: program.firmName, programTitle: program.title, personalRules: voice.personalRules, strict: voice.strict,
    history: history.slice(-LIMITS.sameness.lookback).map((h) => h.answer), allowedText: env.allowedText,
  };
  const variantBase = (hash(`${q.label}|${program.firmId}`) % 97) + (o.variantOffset ?? 0);
  const essayQueue = ctx.preferences.alwaysReviewEssays && ESSAY_TYPES.includes(type) ? "You asked to review every essay answer before it's sent." : null;

  // answer bank: reuse an approved answer to a near-identical question
  const hit = o.bank?.length ? findBankMatch(q.label, type, o.bank, program) : null;
  if (hit) {
    const firmFacts = extractFirmFacts(program, env.firmPage, type, q.label);
    const bankLint = { ...lintOptions, history: [] };
    const sameFirm = hit.firmId != null && hit.firmId === program.firmId;
    const text = sameFirm ? hit.answerText : await callAdapt(env, hit.answerText, firmFacts, limit, bankLint);
    const p = await polish(env, text, { limit, lintOptions: bankLint, firmFacts, draftInput: null, approvedAnswers: [hit.answerText] });
    if (!p.lint.hard.length && p.fc.ok) {
      return {
        ...out, answer: p.answer, fromBank: true, evidence: [{ fact: hit.questionText, source: "answerBank" }], firmFacts,
        factCheck: publicFactCheck(p.fc), lint: p.lint, voiceMatch: p.voiceMatch, queueReason: p.queueReason ?? essayQueue,
      };
    }
    // the adapted answer didn't hold up; write a fresh one
  }

  const evidence: EvidenceFact[] = selectEvidence(ctx, type, q.label, history);
  const firmFacts = extractFirmFacts(program, env.firmPage, type, q.label);
  const draftInput: DraftInput = {
    question: q.label, questionType: type, limit, firmName: program.firmName, programTitle: program.title, track: program.track ?? null,
    evidence, firmFacts, lintOptions, variant: variantBase, contractions: voice.punctuation.contractionRate >= 0.3,
    student: { school: ctx.profile.school, major: ctx.profile.majors[0] ?? null, classYearWord: CLASS_WORDS[ctx.profile.classYear] ?? "student" },
    ...(o.instruction ? { instruction: o.instruction } : {}), ...(o.current ? { current: o.current } : {}),
  };
  const first = await callDraft(env, draftInput, voice.storyBank);
  const p = await polish(env, first, {
    limit, lintOptions, firmFacts, draftInput,
    redraft: (avoid, stripped) => callDraft(env, { ...draftInput, avoid, current: stripped, variant: draftInput.variant + 1 }, voice.storyBank),
  });
  return {
    ...out, answer: p.answer, evidence: evidence.map((e) => ({ fact: e.fact, source: e.source })), firmFacts,
    factCheck: publicFactCheck(p.fc), lint: p.lint, voiceMatch: p.voiceMatch, queueReason: p.queueReason ?? essayQueue,
  };
}

function makeEnv(ctx: StudentContext, program: Program, firmPage: { url: string; text: string } | null | undefined, llm?: LlmClient, meter?: CostMeter): Env {
  const voice = ctx.voice ?? buildVoiceProfile({ samples: ctx.writingSamples, interview: ctx.interview });
  const allowedText = [program.description ?? "", firmPage?.text ?? "", ...studentRecords(ctx).map((r) => r.text)].join("\n");
  return { llm: llm ?? getLlm(), meter, ctx, program, voice, firmPage: firmPage ?? null, allowedText };
}

export async function draftAnswers(args: {
  ctx: StudentContext;
  program: Program;
  questions: QuestionInput[];
  bank: BankEntry[];
  history: HistoryItem[];
  firmPage?: { url: string; text: string } | null;
  llm?: LlmClient;
  meter?: CostMeter;
}): Promise<Array<DraftResult & { fieldId: string }>> {
  const env = makeEnv(args.ctx, args.program, args.firmPage, args.llm, args.meter);
  const history = [...args.history];
  const out: Array<DraftResult & { fieldId: string }> = [];
  for (const q of args.questions) {
    const a = await draftOne(env, q, { bank: args.bank, history });
    out.push({ ...a, fieldId: q.fieldId });
    // answers in this batch count for rotation and sameness of the next ones
    if (a.answer && a.questionType !== "short_factual") history.push({ questionType: a.questionType, answer: a.answer, evidenceSources: a.evidence.map((e) => e.source) });
  }
  return out;
}

export async function regenerateAnswer(args: {
  ctx: StudentContext;
  program: Program;
  question: string;
  questionType?: QuestionType;
  current: string;
  instruction?: string;
  limit?: LengthLimit;
  llm?: LlmClient;
  meter?: CostMeter;
  firmPage?: { url: string; text: string } | null;
  history?: HistoryItem[];
}): Promise<DraftResult> {
  const env = makeEnv(args.ctx, args.program, args.firmPage, args.llm, args.meter);
  return draftOne(env, { fieldId: "regenerate", label: args.question }, {
    forceType: args.questionType, forceLimit: args.limit, instruction: args.instruction, current: args.current, variantOffset: 1, history: args.history ?? [],
  });
}
