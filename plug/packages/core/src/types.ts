// Shared domain types. Every package codes against these.

export type ProgramType =
  | "early_insight" | "diversity" | "sophomore_internship" | "summer_internship"
  | "fellowship" | "case_competition" | "scholarship" | "research";

export const PROGRAM_TYPES: ProgramType[] = [
  "early_insight", "diversity", "sophomore_internship", "summer_internship",
  "fellowship", "case_competition", "scholarship", "research",
];

export type Industry =
  | "finance_ib" | "finance_st" | "finance_am" | "finance_pe_vc" | "consulting"
  | "tech_swe" | "tech_pm" | "tech_data" | "other";

export const INDUSTRIES: Industry[] = [
  "finance_ib", "finance_st", "finance_am", "finance_pe_vc", "consulting", "tech_swe", "tech_pm", "tech_data", "other",
];

export type AtsType =
  | "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workday" | "icims" | "taleo" | "successfactors" | "other";

export type EligibilityGroup =
  | "first_gen" | "women" | "urm" | "lgbtq" | "veteran" | "disability" | "low_income" | `school:${string}`;

export type WorkAuthStatus = "us_citizen" | "permanent_resident" | "visa" | "other";

export interface WorkAuthorization {
  status: WorkAuthStatus;
  visaType?: string | null;
  needsSponsorshipNow: boolean;
  needsSponsorshipFuture: boolean;
  confirmedAt?: string | null;
}

/** "require_us_person" = citizens and PRs only; "no_sponsorship" = must not need sponsorship. */
export type WorkAuthRule = "any" | "no_sponsorship" | "require_us_person" | "unknown";

export type EeoAnswerMode = "answer" | "decline";

export interface EligibilityPrivate {
  firstGen?: boolean | null;
  gender?: string | null;
  raceEthnicity?: string[] | null;
  veteran?: boolean | null;
  disability?: boolean | null;
  lgbtq?: boolean | null;
  lowIncome?: boolean | null;
  /** Per field: answer EEO questions with the stored value, or decline. Default decline. */
  eeoAnswerMode: Partial<Record<"gender" | "raceEthnicity" | "veteran" | "disability" | "lgbtq", EeoAnswerMode>>;
  /** Whether the student opted in to using this data for finding reserved programs. */
  useForMatching: boolean;
}

export interface ResumeParsed {
  name?: string;
  email?: string;
  phone?: string;
  education: Array<{ school: string; degree?: string; major?: string; gradMonth?: number; gradYear?: number; gpa?: number; details?: string[] }>;
  experience: Array<{ org: string; title: string; location?: string; start?: string; end?: string; bullets: string[] }>;
  leadership: Array<{ org: string; title: string; start?: string; end?: string; bullets: string[] }>;
  skills: string[];
  awards: string[];
  links: Array<{ label: string; url: string }>;
}

export type GpaShareMode = "always" | "if_asked" | "never";

export interface StudentProfile {
  userId: string;
  firstName: string;
  lastName: string;
  preferredName?: string | null;
  email: string;
  phone?: string | null;
  school: string;
  classYear: number; // 1 = freshman ... 4 = senior
  gradMonth: number;
  gradYear: number;
  majors: string[];
  minors: string[];
  gpa?: number | null;
  gpaShareMode: GpaShareMode;
  locationCity?: string | null;
  relocate: boolean;
  preferredCities: string[];
  links: Record<string, string>;
  timezone: string;
}

export interface Preferences {
  industries: Industry[];
  programTypes: ProgramType[];
  priorityFirms: string[]; // firm ids or names (lowercased)
  excludedFirms: string[];
  autopilotLevel: 0 | 1 | 2 | 3;
  runFrequency: "daily" | "every_other_day" | "twice_weekly" | "weekly";
  maxSubmissionsPerRun: number;
  digestChannel: "email" | "email_sms";
  digestTime: string; // "07:30"
  quietUntil?: string | null; // ISO date
  showLowFit: boolean;
  alwaysReviewEssays: boolean;
}

export interface VoiceInterview {
  whyIndustry?: string;
  ledSomething?: string;
  proudOf?: string;
}

export interface VoiceProfile {
  rhythm: { meanSentenceLen: number; sdSentenceLen: number; shortSentenceRate: number; meanParagraphSentences: number };
  punctuation: { commasPerSentence: number; semicolonRate: number; colonRate: number; parenRate: number; questionRate: number; contractionRate: number; oxfordComma: boolean | null };
  register: { formality: number; iRate: number; openers: Array<"scene" | "fact" | "claim"> };
  vocabulary: { readingLevel: number; favoriteWords: string[]; neverWords: string[]; spelling: "american" | "british" };
  storyBank: Array<{ title: string; text: string; source: string }>;
  personalRules: string[];
  strict: boolean;
  exemplars: string[];
}

/** Everything the drafter, matcher and filler need to know about one student. */
export interface StudentContext {
  profile: StudentProfile;
  preferences: Preferences;
  workAuth: WorkAuthorization | null;
  eligibility: EligibilityPrivate | null;
  resume: ResumeParsed | null;
  resumeFile?: { path: string; filename: string } | null;
  interview: VoiceInterview;
  writingSamples: string[];
  voice: VoiceProfile | null;
}

export interface Program {
  id: string;
  firmId: string;
  firmName: string;
  title: string;
  programType: ProgramType;
  track?: Industry | null;
  locations: string[];
  classYears: number[]; // empty = unknown
  gradWindow?: { from?: string; to?: string } | null; // "YYYY-MM"
  eligibilityGroups: EligibilityGroup[];
  workAuthRule: WorkAuthRule;
  opensAt?: string | null;
  closesAt?: string | null;
  rolling: boolean;
  applyUrl: string;
  atsType: AtsType;
  requisitionId?: string | null;
  comp?: string | null;
  description?: string | null;
  foundFirst: boolean;
  status: "draft" | "live" | "closed";
  confidence: number;
}

export type ApplicationStatus =
  | "found" | "drafted" | "queued" | "needs_you" | "submitting" | "submitted"
  | "assessment" | "interview" | "offer" | "rejected" | "closed" | "skipped" | "failed";

export type QuestionType =
  | "why_firm" | "why_role" | "about_you" | "leadership" | "teamwork" | "challenge" | "project"
  | "diversity" | "anything_else" | "short_factual" | "ai_usage" | "other";

export interface LengthLimit { chars?: number; words?: number }

export interface DraftedAnswer {
  question: string;
  questionType: QuestionType;
  answer: string;
  evidence: Array<{ fact: string; source: string }>;
  firmFacts: Array<{ fact: string; url: string }>;
  factCheck: { ok: boolean; unsupported: string[]; claims: Array<{ claim: string; label: "supported" | "paraphrase" | "unsupported"; source?: string }> };
  lint: LintReport;
  voiceMatch: number; // 0..1
  /** If set, the answer may not be auto-submitted and must go to the student. */
  queueReason?: string | null;
  fromBank?: boolean;
}

export interface LintFlag {
  rule: string;
  severity: "hard" | "soft";
  message: string;
  snippet?: string;
}

export interface LintReport { hard: LintFlag[]; soft: LintFlag[] }
