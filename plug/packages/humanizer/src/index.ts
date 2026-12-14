// @plug/humanizer: voice profiles, drafting, fact checking and the AI-tell linter (docs/04).
import "./fake";

export { lint, parsePersonalRule, ngramOverlap, KNOWN_FIRMS, ruleIdForKind } from "./lint";
export type { LintOptions, LintReport, LintFlag, ParsedRule } from "./lint";
export { scanTells, AI_WORDS, type TellFlag, type RhythmStats } from "./tells";
export { buildVoiceProfile, voiceMatch, learnFromEdits, textFeatures, STRICT_RULES } from "./voice";
export { classifyQuestion, parseLimit, isAiUsageQuestion, isWorkAuthQuestion, isEeoQuestion } from "./classify";
export { selectEvidence, factPool, backgroundMaterial, type EvidenceFact, type HistoryItem } from "./evidence";
export { extractFirmFacts, type FirmFact } from "./firmfacts";
export { draftAnswers, regenerateAnswer, answerShortFactual, answerFromRecords, isPromptLike, normalizeQuestion, questionSimilarity, findBankMatch, VOICE_MATCH_MIN } from "./draft";
export type { QuestionInput, BankEntry, DraftResult } from "./draft";
export { factCheck, factCheckDetailed, checkClaim, splitClaims, removeClaims } from "./factcheck";
export { parseResume, parseResumeText, pdfText, docxText, ResumeSchema, ResumeError } from "./resume";
export { mechanicalFix, enforceLimit } from "./fixes";
export { studentRecords } from "./records";
