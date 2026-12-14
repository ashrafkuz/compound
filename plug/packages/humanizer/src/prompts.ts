// Every prompt the humanizer sends. Long shared system prompts are sent with cacheSystem: true.
import type { LengthLimit, QuestionType, VoiceProfile } from "@plug/core";
import { AI_WORDS } from "./tells";

export const WRITING_RULES = `Writing rules (docs/04 §4). Follow all of them.
- Specific over impressive: what happened, who, how many, when. If a sentence has no concrete fact under it, cut it.
- Plain verbs (is, has, built, ran, wrote) over stiff ones (serves as, spearheaded, utilized).
- Vary sentence length the way the student does. Mix punctuation naturally (parentheses, colons, semicolons) when the student's samples do. Never two very short sentences in a row.
- Keep the student's quirks; don't sand off casual phrasing they actually use.
- No chatbot residue, no summary closers ("In conclusion", "Overall", "Ultimately"), no "I am writing to", no greeting or sign-off.
- Straight quotes and apostrophes. No em dashes and no spaced hyphens used as dashes.
- No lists of three ("a, b, and c") and no three-beat rhythms. Pick the one or two items that are true.
- No negative parallelisms: "not just X but Y", "not only", "X rather than Y", "it's not X, it's Y".
- No trailing -ing commentary (", highlighting...", ", ensuring...").
- No promotional tone: no "passionate about", renowned, prestigious, world-class, groundbreaking, cutting-edge.
- Never praise the firm's culture or reputation. Never open with "Ever since I was young" or "In today's fast-paced world".
- Never use these words: ${AI_WORDS.join(", ")}; also avoid "key" as an adjective and abstract "landscape".
- Within the length limit, always. Aim for 85 to 95 percent of it.`;

export const PLAYBOOKS: Record<QuestionType, string> = {
  why_firm: "Why this firm: one specific fact about the firm or program from its own page (given below, with URL), tied to one specific thing the student did or wants. No praise of culture or reputation. Name the program exactly as given.",
  why_role: "Why this industry or role: the moment or experience that started the interest (from the story bank), what they did about it since, and what they want to learn. Concrete, no grand claims.",
  about_you: "Tell us about yourself: two facts from different parts of their life, plain and specific.",
  leadership: "Leadership: one situation, what the student personally did, a result with a number where one exists, and one honest line about what they'd do differently if the length allows (only if it is in their records).",
  teamwork: "Teamwork: one situation, what the student personally did with others, a result with a number where one exists.",
  challenge: "Challenge or failure: one situation, what the student personally did, the result with a number where one exists. Honest, no grand lessons.",
  project: "Project: what they built or did, how, and what came of it, with the numbers from their records.",
  diversity: "Diversity or background: ONLY what the student wrote in their samples or interview about their background. Never infer identity or hardship from demographics. If nothing is given, do not write anything.",
  anything_else: "Anything else: one concrete fact the rest of the application may not show. Short is fine.",
  short_factual: "Short factual field: answer from profile data only.",
  ai_usage: "Never answered by Plug.",
  other: "Answer the question directly with one or two facts from the evidence.",
};

export const DRAFT_SYSTEM = `You draft internship application answers for a college student, in the student's own voice.
You write only from the student's records. Never invent an experience, title, number, skill, award, quote or outcome.
Never state anything about eligibility or work authorization. Firm facts come only from the posting or firm page text you are given, never from memory.
Use the evidence facts given; you may rephrase them but numbers, dates, titles and organization names must stay exactly as written.

${WRITING_RULES}

Question-type playbooks:
${Object.entries(PLAYBOOKS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n")}

Return JSON: {"answer": "..."} with the answer text only.`;

export const REVISE_SYSTEM = `You are the humanize pass for a student's application answer.
You get the answer and a list of flagged spans (AI-writing tells, rule breaks, voice mismatches).
Rewrite ONLY the flagged spans; leave every other sentence exactly as it is.
Keep every fact fixed: do not add, remove or change numbers, dates, titles, organization names or outcomes.
Do not add new facts.

${WRITING_RULES}

Return JSON: {"answer": "..."} with the full revised answer.`;

export const ADAPT_SYSTEM = `You adapt an answer the student already approved for a near-identical question at another firm.
Refresh only the firm-specific parts (firm name, program name, firm facts) using the new firm's facts given; keep the student's wording everywhere else.
Never carry over facts about the old firm. Never add facts about the student.

${WRITING_RULES}

Return JSON: {"answer": "..."}.`;

export const CLAIMS_SYSTEM = `Split an application answer into atomic factual claims about the student or the firm.
One claim per fact. Keep each claim's numbers, dates, titles and names exactly as written in the answer.
Skip pure opinions and wishes ("I want to learn...") only if they contain no facts; include them otherwise.
Return JSON: {"claims": [{"claim": "..."}]}.`;

export const RESUME_SYSTEM = `Extract a student's resume into structured JSON. Copy text exactly; never infer or invent.
Dates as "YYYY-MM" when month and year are known, "YYYY" when only the year is. Omit fields you can't find.
GPA as a number only if printed. Bullets verbatim without the bullet character.
Put clubs, student organizations and volunteer roles under "leadership"; paid or unpaid jobs and internships under "experience".`;

const fmtLimit = (l: LengthLimit | null | undefined) => {
  if (!l) return "no stated limit (keep it under 150 words)";
  const parts: string[] = [];
  if (l.chars) parts.push(`${l.chars} characters (target ${Math.floor(l.chars * 0.85)} to ${Math.floor(l.chars * 0.95)})`);
  if (l.words) parts.push(`${l.words} words (target ${Math.floor(l.words * 0.85)} to ${Math.floor(l.words * 0.95)})`);
  return parts.join(" and ");
};

export function voiceSummary(v: VoiceProfile | null): string {
  if (!v) return "No voice profile yet: write plainly, first person, mixed sentence lengths.";
  return [
    `Sentences average ${v.rhythm.meanSentenceLen} words (spread ${v.rhythm.sdSentenceLen}); ${Math.round(v.rhythm.shortSentenceRate * 100)}% are short.`,
    `Commas per sentence ${v.punctuation.commasPerSentence}; semicolons ${v.punctuation.semicolonRate}, colons ${v.punctuation.colonRate}, parentheses ${v.punctuation.parenRate} per sentence; contractions ${Math.round(v.punctuation.contractionRate * 100)}% of the time; Oxford comma: ${v.punctuation.oxfordComma ?? "unknown"}.`,
    `Formality ${v.register.formality}/5; "I" ${v.register.iRate} times per sentence; opens with: ${v.register.openers.join(", ")}.`,
    `Reading level ${v.vocabulary.readingLevel}; ${v.vocabulary.spelling} spelling; words they use: ${v.vocabulary.favoriteWords.join(", ") || "n/a"}; never use: ${v.vocabulary.neverWords.join(", ") || "n/a"}.`,
    `Personal rules (hard): ${v.personalRules.length ? v.personalRules.join("; ") : "none"}.`,
    `Exemplar passages in their voice:\n${v.exemplars.map((e) => `> ${e}`).join("\n")}`,
  ].join("\n");
}

export interface DraftPromptArgs {
  question: string;
  questionType: QuestionType;
  limit: LengthLimit | null;
  firmName: string;
  programTitle: string;
  evidence: Array<{ fact: string; source: string }>;
  firmFacts: Array<{ fact: string; url: string }>;
  storyBank: Array<{ title: string; text: string }>;
  voice: VoiceProfile | null;
  avoid?: string[];
  instruction?: string;
  current?: string;
}

export function draftPrompt(a: DraftPromptArgs): string {
  return [
    `Firm: ${a.firmName}\nProgram (name it exactly like this): ${a.programTitle}`,
    `Question (${a.questionType}): ${a.question}`,
    `Length limit: ${fmtLimit(a.limit)}`,
    `Playbook: ${PLAYBOOKS[a.questionType]}`,
    `Evidence from the student's records (use only these):\n${a.evidence.map((e) => `- ${e.fact} [${e.source}]`).join("\n") || "- none"}`,
    `Firm facts (from the posting or firm page only):\n${a.firmFacts.map((f) => `- ${f.fact} [${f.url}]`).join("\n") || "- none"}`,
    a.storyBank.length ? `Story bank (student's own words):\n${a.storyBank.map((s) => `- ${s.title}: ${s.text}`).join("\n")}` : "",
    `Voice profile:\n${voiceSummary(a.voice)}`,
    a.current ? `Current answer:\n${a.current}` : "",
    a.instruction ? `The student asked: "${a.instruction}". Follow it only where it doesn't need facts beyond the records above.` : "",
    a.avoid?.length ? `These claims could not be verified; do not make them again:\n${a.avoid.map((c) => `- ${c}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function revisePrompt(text: string, flags: Array<{ rule: string; message: string; snippet?: string }>, limit: LengthLimit | null, voice: VoiceProfile | null): string {
  return [
    `Answer:\n${text}`,
    `Flagged spans (fix only these):\n${flags.map((f) => `- [${f.rule}] ${f.message}${f.snippet ? `: "${f.snippet}"` : ""}`).join("\n")}`,
    `Length limit: ${fmtLimit(limit)}`,
    `Voice profile:\n${voiceSummary(voice)}`,
  ].join("\n\n");
}

export function adaptPrompt(answer: string, firmName: string, programTitle: string, firmFacts: Array<{ fact: string; url: string }>, limit: LengthLimit | null): string {
  return [
    `Approved answer:\n${answer}`,
    `New firm: ${firmName}\nNew program (exact name): ${programTitle}`,
    `New firm facts:\n${firmFacts.map((f) => `- ${f.fact} [${f.url}]`).join("\n") || "- none"}`,
    `Length limit: ${fmtLimit(limit)}`,
  ].join("\n\n");
}

export function claimsPrompt(answer: string): string {
  return `Answer:\n${answer}`;
}

export function resumePrompt(text?: string): string {
  return text ? `Resume text:\n${text}` : "The resume is attached as a document. Extract it.";
}
