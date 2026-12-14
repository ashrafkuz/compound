import { z } from "zod/v4";
import {
  getLlm, INDUSTRIES, log, PROGRAM_TYPES, type CostMeter, type EligibilityGroup, type Industry, type LlmClient, type ProgramType, type WorkAuthRule,
} from "@plug/core";
import type { ProgramDraft, RawPosting } from "./types";
import { programKeyFor } from "./util";

// ---------- rules ----------

const RELEVANT = /\b(intern(ship)?s?|co-?op|insights?|sophomores?|freshm[ae]n|first[- ]year|second[- ]year|early[- ]careers?|early id|discovery|explore(r)?|diversity|fellows(hip)?|scholars?(hip)?|case (competition|challenge)|summer (analyst|associate|program|scholar)|spring week|launch(ing)? (program|leaders?)|preview (day|program)|externship|academy for students)\b/i;
const EXCLUDE = /\b(senior|sr\.?|staff|principal|manager|director|vice president|vp|head of|lead\b|mba|ph\.?d|doctoral|post-?doc|new grad(uate)?|full[- ]time|experienced|associate director|counsel|attorney|recruiter)\b/i;
const MBA_SUMMER_ASSOCIATE = /\bsummer associate\b/i;
const STUDENT_HINT = /\b(undergraduate|students?|currently enrolled|rising (sophomore|junior|senior)|class of 20\d\d|graduat(e|ing) (in|between) )/i;

export function isRelevantTitle(title: string): boolean {
  if (MBA_SUMMER_ASSOCIATE.test(title)) return false;
  if (!RELEVANT.test(title)) return false;
  if (/\b(manager|director|mba|ph\.?d|doctoral|post-?doc|vice president|head of|counsel|attorney|recruiter)\b/i.test(title)) return false;
  // "Senior" in a title can be "Rising Senior Intern"; only exclude when it isn't about class year.
  const t = title.replace(/rising (senior|junior|sophomore)s?/gi, "").replace(/\b(freshman|sophomore|junior|senior) (year|students?)\b/gi, "");
  return !EXCLUDE.test(t) || /\bintern(ship)?s?\b/i.test(title);
}

export function programTypeFor(title: string, text = ""): { type: ProgramType; strong: boolean } {
  const t = title.toLowerCase();
  if (/scholarships?\b|\bscholars? program/.test(t)) return { type: "scholarship", strong: true };
  if (/case (competition|challenge)/.test(t)) return { type: "case_competition", strong: true };
  if (/fellows(hip)?/.test(t)) return { type: "fellowship", strong: true };
  if (/diversity|women|black|latin[oxa]?|hispanic|first[- ]gen|lgbt|veteran|underrepresented|\bheritage\b|possibilities|emerging scholars|launching leaders|advancing black/.test(t)) return { type: "diversity", strong: true };
  if (/insight|discovery|explore|preview|spring week|early id|open house|\bday\b|summit|academy|externship|immersion/.test(t)) return { type: "early_insight", strong: true };
  if (/sophomore|second[- ]year|freshm[ae]n|first[- ]year/.test(t)) return { type: "sophomore_internship", strong: true };
  if (/research (intern|assistant|program)|\bresearch\b.*\bintern/.test(t)) return { type: "research", strong: true };
  if (/intern|summer analyst|co-?op/.test(t)) return { type: "summer_internship", strong: true };
  const x = text.toLowerCase();
  if (/case competition/.test(x)) return { type: "case_competition", strong: false };
  if (/scholarship/.test(x)) return { type: "scholarship", strong: false };
  if (/internship/.test(x)) return { type: "summer_internship", strong: false };
  return { type: "summer_internship", strong: false };
}

export function trackFor(title: string, department = "", text = ""): Industry | null {
  const t = `${title} ${department}`.toLowerCase();
  const rules: Array<[RegExp, Industry]> = [
    [/investment bank|\bibd?\b|m&a|mergers|capital markets|corporate finance|advisory|restructuring/, "finance_ib"],
    [/sales (&|and) trading|s&t|\btrading\b|\btrader\b|markets|quant(itative)? (research|trad|analyst)|\bquant\b/, "finance_st"],
    [/asset management|wealth|investment management|portfolio|\bam\b|investor relations|research analyst/, "finance_am"],
    [/private equity|venture|\bvc\b|\bpe\b|growth equity|principal investing/, "finance_pe_vc"],
    [/consult|strategy|advisory services/, "consulting"],
    [/product manag|\bpm\b|product intern|\bapm\b/, "tech_pm"],
    [/data (science|scien|engineer|analyst|analytics)|machine learning|\bml\b|\bai\b|analytics|statistic/, "tech_data"],
    [/software|engineer|developer|\bswe\b|sde|full ?stack|front ?end|back ?end|infrastructure|security|mobile|platform/, "tech_swe"],
  ];
  for (const [re, ind] of rules) if (re.test(t)) return ind;
  const x = text.toLowerCase();
  for (const [re, ind] of rules) if (re.test(x.slice(0, 600))) return ind;
  if (/finance|banking/.test(t)) return "finance_ib";
  return null;
}

/** Academic year the posting is for: in Dec 2026, seniors graduate in 2027. */
function seniorGradYear(now: Date) {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function classYearsFor(title: string, text = "", now = new Date()): { classYears: number[]; gradWindow: { from?: string; to?: string } | null } {
  const s = `${title}\n${text}`.toLowerCase();
  const years = new Set<number>();
  if (/rising sophomores?/.test(s)) years.add(1);
  if (/rising juniors?/.test(s)) years.add(2);
  if (/rising seniors?/.test(s)) years.add(3);
  const plain = s.replace(/rising (sophomores?|juniors?|seniors?)/g, " ");
  const yr = "(students?|undergrad\\w*|and|or|college|of college)";
  if (new RegExp(`\\b(freshm[ae]n|first[- ]year ${yr})`).test(plain) || /\bfirst (or|and) second[- ]year/.test(plain)) years.add(1);
  if (new RegExp(`\\b(sophomores?|second[- ]year ${yr})`).test(plain) || /\bfirst (or|and) second[- ]year/.test(plain)) years.add(2);
  if (new RegExp(`\\b(juniors?|third[- ]year ${yr}|penultimate[- ]year)`).test(plain)) years.add(3);
  if (/\b(final[- ]year|graduating seniors?)/.test(plain)) years.add(4);

  let gradWindow: { from?: string; to?: string } | null = null;
  const between = s.match(/graduat\w*\s+(?:date\s+)?(?:between|from)\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(20\d\d)\s+(?:and|to|-)\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(20\d\d)/);
  const single = s.match(/(?:class of|graduat\w*\s+(?:in|by)\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+)?)\s*(20\d\d)/);
  const sg = seniorGradYear(now);
  const yearOf = (gy: number) => 4 - (gy - sg);
  if (between) {
    const fm = between[1] ? MONTHS[between[1]]! : 1;
    const tm = between[3] ? MONTHS[between[3]]! : 12;
    gradWindow = { from: `${between[2]}-${String(fm).padStart(2, "0")}`, to: `${between[4]}-${String(tm).padStart(2, "0")}` };
    if (years.size === 0) {
      for (let gy = Number(between[2]); gy <= Number(between[4]); gy++) {
        const y = yearOf(gy);
        if (y >= 1 && y <= 4) years.add(y);
      }
    }
  } else if (single) {
    const gy = Number(single[2]);
    const y = yearOf(gy);
    if (years.size === 0 && y >= 1 && y <= 4) years.add(y);
  }
  return { classYears: [...years].sort(), gradWindow };
}

const NO_SPONSOR = /(without (the need for |requiring )?(current or future |future |current )?(visa |employment visa |immigration )?sponsorship)|((not|unable to|cannot|will not|won't|does not|do not) (be able to )?(provide |offer )?(visa |immigration )?sponsor)|(no (visa )?sponsorship)|(sponsorship (is )?not (available|provided|offered))|(authorized to work in the (u\.?s\.?|united states) (now and in the future )?without)/i;
const US_PERSON = /(u\.?s\.? citizen(ship)?\b|united states citizen|security clearance|must be a u\.?s\.? person|us persons?\b|green card holders?|lawful permanent residents? (only|required))/i;
const SPONSOR_OK = /(sponsorship (is )?available|will sponsor|able to sponsor|open to sponsoring|international students (are )?(welcome|eligible|encouraged)|regardless of (citizenship|visa))/i;

export function workAuthRuleFor(text: string): WorkAuthRule {
  if (US_PERSON.test(text) && !/not required to be a u\.?s\.? citizen/i.test(text)) return "require_us_person";
  if (NO_SPONSOR.test(text)) return "no_sponsorship";
  if (SPONSOR_OK.test(text)) return "any";
  return "unknown";
}

const GROUP_CUES = /(open to|designed for|for students who|eligible|eligibility|candidates who|students who identify|is for|aimed at|reserved for|we welcome applications from|must identify)/i;
const EEO_BOILERPLATE = /(discriminat|equal (employment )?opportunit|regardless of|without regard|affirmative action|protected (veteran|class)|e-?verify|reasonable accommodation)/i;

export function eligibilityGroupsFor(title: string, text = ""): EligibilityGroup[] {
  const groups = new Set<EligibilityGroup>();
  const scan = (s: string) => {
    if (/\bwomen\b|female|identify as (a )?wom[ae]n|women'?s/i.test(s)) groups.add("women");
    if (/first[- ]gen(eration)?/i.test(s)) groups.add("first_gen");
    if (/\bblack\b|african[- ]american|hispanic|latin[oxa]|native american|indigenous|underrepresented (minorit|groups|communities|backgrounds)|\burm\b|historically underrepresented/i.test(s)) groups.add("urm");
    if (/lgbt|lgbtq|queer|out for undergrad/i.test(s)) groups.add("lgbtq");
    if (/\bveterans?\b|military/i.test(s)) groups.add("veteran");
    if (/(students|people|individuals) with disabilit|disabilit(y|ies) (community|inclusion)/i.test(s)) groups.add("disability");
    if (/low[- ]income|pell[- ]eligible|pell grant/i.test(s)) groups.add("low_income");
  };
  scan(title);
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const sen of sentences) if (GROUP_CUES.test(sen) && !EEO_BOILERPLATE.test(sen)) scan(sen);
  return [...groups];
}

export interface RuleResult {
  relevant: boolean;
  ambiguous: boolean;
  draft?: ProgramDraft;
}

export function classifyByRules(p: RawPosting, now = new Date()): RuleResult {
  const text = p.description ?? "";
  const titleRelevant = isRelevantTitle(p.title);
  const ambiguous = !titleRelevant && !EXCLUDE.test(p.title) && /\b(internship|intern program|summer program)\b/i.test(text) && STUDENT_HINT.test(text);
  if (!titleRelevant) return { relevant: false, ambiguous };
  const { type, strong } = programTypeFor(p.title, text);
  const { classYears, gradWindow } = classYearsFor(p.title, text, now);
  const workAuthRule = workAuthRuleFor(text);
  const eligibilityGroups = eligibilityGroupsFor(p.title, text);
  let confidence = strong ? 0.9 : 0.75;
  if (type === "diversity" && eligibilityGroups.length === 0) confidence -= 0.1; // reserved program but group unclear
  if (!text.trim()) confidence -= 0.05;
  return {
    relevant: true,
    ambiguous: false,
    draft: toDraft(p, {
      programType: type, track: trackFor(p.title, p.department, text), classYears, gradWindow, eligibilityGroups, workAuthRule,
      confidence: Math.max(0, Math.min(1, confidence)), method: "rules",
    }),
  };
}

function toDraft(p: RawPosting, c: Pick<ProgramDraft, "programType" | "track" | "classYears" | "gradWindow" | "eligibilityGroups" | "workAuthRule" | "confidence" | "method">): ProgramDraft {
  return {
    firmName: p.firmName, programKey: programKeyFor(p.firmName, p.title), title: p.title, locations: p.locations,
    opensAt: p.postedAt ?? null, closesAt: null, rolling: true, applyUrl: p.url, atsType: p.ats, requisitionId: p.requisitionId ?? p.externalId,
    comp: p.comp ?? null, description: p.description ? p.description.slice(0, 4000) : null, foundFirst: false, externalId: p.externalId,
    ...c,
  };
}

// ---------- LLM fallback ----------

export const ClassifySchema = z.object({
  relevant: z.boolean(),
  programType: z.enum(PROGRAM_TYPES as [ProgramType, ...ProgramType[]]),
  track: z.enum(INDUSTRIES as [Industry, ...Industry[]]).nullable(),
  classYears: z.array(z.number().int().min(1).max(4)),
  workAuthRule: z.enum(["any", "no_sponsorship", "require_us_person", "unknown"]),
  eligibilityGroups: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type ClassifyOutput = z.infer<typeof ClassifySchema>;

const SYSTEM = `You classify job postings for Plug, which helps US college underclassmen find early programs.
Decide if the posting is an undergraduate internship, early insight program, diversity program, fellowship,
scholarship, case competition or research program. Full-time, MBA, PhD and experienced roles are not relevant.
Only report eligibility groups and work-authorization rules the posting states outright. Never guess; use
"unknown" or an empty list when it isn't stated. EEO boilerplate is not an eligibility rule.`;

export interface ClassifyOptions { now?: Date; meter?: CostMeter }

/** Rules first; the fast model only sees postings the rules can't decide. Drops non-intern/non-early roles. */
export async function classifyPostings(postings: RawPosting[], llm?: LlmClient, opts: ClassifyOptions = {}): Promise<ProgramDraft[]> {
  const out: ProgramDraft[] = [];
  for (const p of postings) {
    const r = classifyByRules(p, opts.now);
    if (r.draft) { out.push(r.draft); continue; }
    if (!r.ambiguous) continue;
    const client = llm ?? getLlm();
    const input = { title: p.title, firmName: p.firmName, department: p.department ?? null, locations: p.locations, description: (p.description ?? "").slice(0, 3000) };
    let res;
    try {
      res = await client.json({
        task: "sources.classify", tier: "fast", system: SYSTEM, cacheSystem: true, schema: ClassifySchema, input, maxTokens: 2000,
        prompt: `Posting:\n${JSON.stringify(input, null, 1)}\n\nReturn the classification.`,
      });
    } catch (e) {
      // One unclassifiable posting must not fail the whole source; it is retried on the next refresh.
      log.warn("classify skipped a posting", { firm: p.firmName, title: p.title.slice(0, 80), error: (e as Error).message.slice(0, 200) });
      continue;
    }
    const { data, usage } = res;
    opts.meter?.add(usage);
    if (!data.relevant) continue;
    const groups = data.eligibilityGroups.filter((g) => /^(first_gen|women|urm|lgbtq|veteran|disability|low_income|school:.+)$/.test(g)) as EligibilityGroup[];
    out.push(toDraft(p, {
      programType: data.programType, track: data.track, classYears: data.classYears, gradWindow: null, eligibilityGroups: groups,
      workAuthRule: data.workAuthRule, confidence: Math.min(data.confidence, 0.84), method: "llm",
    }));
  }
  return out;
}
