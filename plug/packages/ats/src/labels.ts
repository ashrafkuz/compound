// Rule-based mapping from a form field (label, name, kind) to a ProfileKey. Rules first; anything left over goes
// to the LLM form reader (formReader.ts), which is confidence-gated.
import type { ProfileKey } from "@plug/core";

export interface LabelInput { label: string; name: string; domId: string; kind: string; eeo: boolean; custom: boolean }
export interface LabelMatch { profileKey: ProfileKey; confidence: number; rule: string }

const AI_USAGE = /\b(AI|A\.I\.|artificial intelligence|chat ?gpt|generative|LLM|large language model|claude|gemini|copilot)\b/i;

/** Questions that ask whether AI helped with the application. Plug never answers these (docs/07 rule 6). */
export function isAiUsageQuestion(label: string): boolean {
  return AI_USAGE.test(label) && /\b(use|used|using|help|assist|assisted|write|wrote|generate|generated|tools?)\b/i.test(label);
}

const NAME_HINTS: Array<[RegExp, ProfileKey]> = [
  [/^(first_?name|firstname|given_?name|job_application\[first_name\])$/i, "first_name"],
  [/^(last_?name|lastname|family_?name|surname|job_application\[last_name\])$/i, "last_name"],
  [/^(preferred_?(first_?)?name)$/i, "preferred_name"],
  [/^(_systemfield_name|name|full_?name)$/i, "full_name"],
  [/^(_systemfield_email|email|email_address|job_application\[email\])$/i, "email"],
  [/^(phone|phone_?number|job_application\[phone\])$/i, "phone"],
  [/^(_systemfield_resume|resume|resume_?file|job_application\[resume\])$/i, "resume"],
  [/^(_systemfield_cover_letter|cover_?letter|job_application\[cover_letter\])$/i, "cover_letter"],
  [/^urls\[linkedin\]$/i, "linkedin"],
  [/^urls\[github\]$/i, "github"],
  [/^urls\[(portfolio|website)\]$/i, "website"],
  [/^school--\d+$/i, "school"],
  [/^degree--\d+$/i, "degree"],
  [/^discipline--\d+$/i, "major"],
  [/^end-year--\d+$/i, "grad_year"],
  [/^end-month--\d+$/i, "grad_month"],
  [/^(gender|eeo\[gender\]|_systemfield_eeoc_gender|job_application\[gender\])$/i, "eeo_gender"],
  [/^(race|hispanic_ethnicity|eeo\[race\]|_systemfield_eeoc_race|job_application\[(race|hispanic_ethnicity)\])$/i, "eeo_race"],
  [/^(veteran_status|eeo\[veteran\]|_systemfield_eeoc_veteran_status|job_application\[veteran_status\])$/i, "eeo_veteran"],
  [/^(disability_status|eeo\[disability\]|_systemfield_eeoc_disability_status|job_application\[disability_status\])$/i, "eeo_disability"],
];

export function mapByRules(f: LabelInput): LabelMatch | null {
  const label = f.label.replace(/\s+/g, " ").trim();
  const l = label.toLowerCase();
  const short = label.length <= 60 && !/\bwhy\b/i.test(label);

  if (isAiUsageQuestion(label)) return { profileKey: "custom", confidence: 0.95, rule: "ai_usage" };

  for (const [re, key] of NAME_HINTS) {
    if (re.test(f.name) || (f.domId && re.test(f.domId))) {
      // A file input named "resume" is the resume; a text input with that name is not.
      if ((key === "resume" || key === "cover_letter") && f.kind !== "file") continue;
      return { profileKey: key, confidence: 0.99, rule: `name:${key}` };
    }
  }

  if (/(legally )?authori[sz]ed to work|eligible to work|work authori[sz]ation|right to work/.test(l)) return { profileKey: "work_auth_us", confidence: 0.95, rule: "work_auth" };
  if (/sponsor/.test(l)) {
    if (/future/.test(l)) return { profileKey: "sponsorship_future", confidence: 0.95, rule: "sponsorship_future" };
    if (/\b(now|currently|current)\b/.test(l)) return { profileKey: "sponsorship_now", confidence: 0.95, rule: "sponsorship_now" };
    return { profileKey: "sponsorship_future", confidence: 0.93, rule: "sponsorship" };
  }
  if (/how did you (hear|find|learn)|where did you (hear|find|learn)|referral source|how you heard/.test(l)) return { profileKey: "how_heard", confidence: 0.95, rule: "how_heard" };

  if (f.eeo || /\b(gender|race|ethnicity|hispanic|latin[oax]|veteran|disabilit|sexual orientation|lgbt|transgender)/.test(l)) {
    if (/sexual orientation|lgbt|transgender/.test(l)) return { profileKey: "eeo_lgbtq", confidence: 0.95, rule: "eeo_lgbtq" };
    if (/veteran/.test(l)) return { profileKey: "eeo_veteran", confidence: 0.95, rule: "eeo_veteran" };
    if (/disabilit/.test(l)) return { profileKey: "eeo_disability", confidence: 0.95, rule: "eeo_disability" };
    if (/race|ethnicity|hispanic|latin[oax]/.test(l)) return { profileKey: "eeo_race", confidence: 0.95, rule: "eeo_race" };
    if (/gender|\bsex\b/.test(l)) return { profileKey: "eeo_gender", confidence: 0.95, rule: "eeo_gender" };
  }

  if (f.kind === "file") {
    if (/resume|\bcv\b|curriculum/.test(l)) return { profileKey: "resume", confidence: 0.97, rule: "resume" };
    if (/cover letter/.test(l)) return { profileKey: "cover_letter", confidence: 0.95, rule: "cover_letter" };
  }

  if (short) {
    if (/preferred (first )?name|nickname/.test(l)) return { profileKey: "preferred_name", confidence: 0.95, rule: "preferred_name" };
    if (/^(legal )?first name|given name|^first$/.test(l)) return { profileKey: "first_name", confidence: 0.96, rule: "first_name" };
    if (/^(legal )?last name|surname|family name|^last$/.test(l)) return { profileKey: "last_name", confidence: 0.96, rule: "last_name" };
    if (/^(your )?(full (legal )?)?name$|^full name|^legal name/.test(l)) return { profileKey: "full_name", confidence: 0.95, rule: "full_name" };
    if (/e-?mail/.test(l)) return { profileKey: "email", confidence: 0.96, rule: "email" };
    if (/phone|mobile|cell/.test(l)) return { profileKey: "phone", confidence: 0.95, rule: "phone" };
    if (/linkedin/.test(l)) return { profileKey: "linkedin", confidence: 0.96, rule: "linkedin" };
    if (/github/.test(l)) return { profileKey: "github", confidence: 0.96, rule: "github" };
    if (/portfolio|personal (web)?site|^website/.test(l)) return { profileKey: "website", confidence: 0.93, rule: "website" };
    if (/\bgpa\b|grade point/.test(l)) return { profileKey: "gpa", confidence: 0.96, rule: "gpa" };
    if (/graduat|class of|end date/.test(l)) {
      if (/month/.test(l) && !/year/.test(l)) return { profileKey: "grad_month", confidence: 0.93, rule: "grad_month" };
      if (/year/.test(l) && !/month|mm/.test(l)) return { profileKey: "grad_year", confidence: 0.93, rule: "grad_year" };
      return { profileKey: "grad_date", confidence: 0.93, rule: "grad_date" };
    }
    if (/\b(school|university|college|institution)\b/.test(l) && !/high school/.test(l)) return { profileKey: "school", confidence: 0.93, rule: "school" };
    if (/\bdegree\b/.test(l)) return { profileKey: "degree", confidence: 0.92, rule: "degree" };
    if (/\bmajor\b|field of study|discipline|concentration/.test(l)) return { profileKey: "major", confidence: 0.92, rule: "major" };
    if (/^(current )?location$|^city|where are you (currently )?(based|located)/.test(l)) return { profileKey: "location", confidence: 0.92, rule: "location" };
    if (/cover letter/.test(l)) return { profileKey: "cover_letter", confidence: 0.9, rule: "cover_letter_text" };
  }

  if (f.kind === "textarea" || /\?/.test(label) || label.length > 60) return { profileKey: "custom", confidence: 0.9, rule: "question" };
  return null;
}
