// Build what to type into each field from the student's records. Rules (docs/07 section 1):
// - never invent: a field with no source value is left empty (and reported if required)
// - work authorization and sponsorship come only from ctx.workAuth; unknown means empty and queued
// - EEO answers come only from ctx.eligibility per eeoAnswerMode; the default is to decline
// - "did you use AI" questions are never answered automatically
// - fields the form reader is unsure about (< 0.9) are never filled from the profile
import { LIMITS, type FillPlan, type FillValue, type FormField, type FormSchema, type StudentContext } from "@plug/core";
import { isAiUsageQuestion } from "./labels";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, " ").trim();

/** Pick the option that best matches `wanted` (exact, then prefix, then contains). */
export function matchOption(options: string[], wanted: string): string | null {
  const w = norm(wanted);
  if (!w) return null;
  return (
    options.find((o) => norm(o) === w) ??
    options.find((o) => norm(o).startsWith(w + " ")) ??
    options.find((o) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(norm(o))) ??
    null
  );
}

const DECLINE = /decline|don't wish|do not wish|prefer not|not want to answer|don't want to answer|choose not|not to (answer|disclose|say)|rather not|wish not/i;

/** The "decline to answer" option of an EEO question, if it has one. */
export function declineOption(options: string[]): string | null {
  return options.find((o) => DECLINE.test(o)) ?? null;
}

function yesNo(field: FormField, yes: boolean): string | null {
  const opts = field.options ?? [];
  if (!opts.length) return yes ? "Yes" : "No";
  return opts.find((o) => (yes ? /^\s*yes\b/i : /^\s*no\b/i).test(o)) ?? null;
}

function gradDate(field: FormField, month: number, year: number): string {
  const mm = String(month).padStart(2, "0");
  if (field.kind === "date") return `${year}-${mm}-01`;
  const l = field.label.toLowerCase();
  if (/mm\s*\/\s*yyyy/.test(l)) return `${mm}/${year}`;
  if (/mm\s*\/\s*yy\b/.test(l)) return `${mm}/${String(year).slice(-2)}`;
  if (/yyyy-mm/.test(l)) return `${year}-${mm}`;
  return `${MONTHS[month - 1]} ${year}`;
}

type EeoField = "gender" | "raceEthnicity" | "veteran" | "disability" | "lgbtq";

/** EEO: the stored answer only when the student chose "answer" for that field and it maps to an option; else decline. */
function eeoValue(field: FormField, ctx: StudentContext): string | null {
  const opts = field.options ?? [];
  const decline = declineOption(opts);
  const el = ctx.eligibility;
  const which: EeoField | null =
    field.profileKey === "eeo_gender" ? "gender" : field.profileKey === "eeo_race" ? "raceEthnicity" : field.profileKey === "eeo_veteran" ? "veteran"
      : field.profileKey === "eeo_disability" ? "disability" : field.profileKey === "eeo_lgbtq" ? "lgbtq" : null;
  const mode = which && el ? el.eeoAnswerMode?.[which] : undefined;
  if (mode !== "answer" || !el || !which) return decline;

  let answer: string | null = null;
  if (which === "gender" && el.gender) answer = matchOption(opts, el.gender);
  if (which === "raceEthnicity" && el.raceEthnicity?.length) {
    const races = el.raceEthnicity;
    if (/hispanic|latin/i.test(field.label) && !/race/i.test(field.label)) {
      // "Are you Hispanic/Latino?" asked on its own.
      answer = yesNo(field, races.some((r) => /hispanic|latin/i.test(r)));
    } else if (races.length > 1) {
      answer = opts.find((o) => /two or more|multiple|multiracial/i.test(o)) ?? null;
    } else answer = matchOption(opts, races[0]!);
  }
  if (which === "veteran" && typeof el.veteran === "boolean") {
    answer = el.veteran
      ? (opts.find((o) => /\b(i am a|identify as|protected) veteran|i identify as one or more/i.test(o) && !/\bnot\b/i.test(o)) ?? null)
      : (opts.find((o) => /\bnot\b.*veteran|\bno\b/i.test(o) && !DECLINE.test(o)) ?? null);
  }
  if (which === "disability" && typeof el.disability === "boolean") {
    answer = el.disability ? (opts.find((o) => /^\s*yes\b/i.test(o)) ?? null) : (opts.find((o) => /^\s*no\b/i.test(o)) ?? null);
  }
  if (which === "lgbtq" && typeof el.lgbtq === "boolean") answer = yesNo(field, el.lgbtq);
  return answer ?? decline;
}

function hasOptions(field: FormField) {
  return field.kind === "select" || field.kind === "radio";
}

function textOrOption(field: FormField, value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (!hasOptions(field) || !field.options?.length) return value;
  return matchOption(field.options, value);
}

/** First candidate that works for the field (for selects: the first one that matches an option). */
function firstOption(field: FormField, candidates: Array<string | null | undefined>): string | null {
  for (const c of candidates) {
    const v = textOrOption(field, c);
    if (v) return v;
  }
  return null;
}

export function buildFillPlan(
  form: FormSchema,
  ctx: StudentContext,
  answers: Array<{ fieldId: string; answer: string }>,
  resumeFilePath: string | null,
): { plan: FillPlan; missingRequired: string[] } {
  const values: FillValue[] = [];
  const missingRequired: string[] = [];
  const p = ctx.profile;
  const edu = ctx.resume?.education?.[0];
  const answerFor = (id: string) => answers.find((a) => a.fieldId === id)?.answer?.trim() || null;

  for (const field of form.fields) {
    let value: string | null = null;
    let filePath: string | undefined;

    if (isAiUsageQuestion(field.label)) {
      // Never answered automatically, even if a drafted answer exists (docs/07 rule 6, docs/08 #9).
      value = null;
    } else if (field.profileKey === "custom" || field.profileKey === "how_heard" || field.confidence < LIMITS.formReaderConfidenceThreshold) {
      value = textOrOption(field, answerFor(field.id));
      if (value && field.maxLength && value.length > field.maxLength) value = null; // never truncate a drafted answer
    } else {
      switch (field.profileKey) {
        case "first_name": value = p.firstName; break;
        case "last_name": value = p.lastName; break;
        case "preferred_name": value = p.preferredName || (field.required ? p.firstName : null); break;
        case "full_name": value = `${p.firstName} ${p.lastName}`.trim(); break;
        case "email": value = p.email; break;
        case "phone": value = p.phone ?? null; break;
        case "school": value = firstOption(field, [p.school, edu?.school]); break;
        case "degree": value = textOrOption(field, edu?.degree ?? null); break;
        case "major": value = textOrOption(field, p.majors.join(", ") || edu?.major || null); break;
        case "grad_year": value = textOrOption(field, p.gradYear ? String(p.gradYear) : null); break;
        case "grad_month": value = p.gradMonth ? (hasOptions(field) ? matchOption(field.options ?? [], MONTHS[p.gradMonth - 1]!) ?? matchOption(field.options ?? [], String(p.gradMonth)) : MONTHS[p.gradMonth - 1]!) : null; break;
        case "grad_date": value = p.gradMonth && p.gradYear ? gradDate(field, p.gradMonth, p.gradYear) : null; break;
        case "gpa": {
          // always / if_asked: share whenever the form has a GPA field (that is the form asking); never: never.
          const share = p.gpaShareMode === "always" || p.gpaShareMode === "if_asked";
          value = share && typeof p.gpa === "number" ? String(p.gpa) : null;
          break;
        }
        case "linkedin": value = p.links.linkedin ?? null; break;
        case "github": value = p.links.github ?? null; break;
        case "website": value = p.links.website ?? p.links.portfolio ?? null; break;
        case "location": value = p.locationCity ?? null; break;
        case "work_auth_us": {
          const wa = ctx.workAuth;
          // Only citizens and permanent residents are a definite yes. A visa status says nothing definite on its own.
          if (wa && (wa.status === "us_citizen" || wa.status === "permanent_resident")) value = yesNo(field, true);
          break;
        }
        case "sponsorship_now": {
          const wa = ctx.workAuth;
          if (wa) value = yesNo(field, wa.needsSponsorshipNow);
          break;
        }
        case "sponsorship_future": {
          const wa = ctx.workAuth;
          // "now or in the future" is yes if either is true.
          if (wa) value = yesNo(field, wa.needsSponsorshipFuture || (/\bnow\b|current/i.test(field.label) && wa.needsSponsorshipNow));
          break;
        }
        case "eeo_gender": case "eeo_race": case "eeo_veteran": case "eeo_disability": case "eeo_lgbtq":
          value = eeoValue(field, ctx);
          break;
        case "resume":
          if (resumeFilePath) { filePath = resumeFilePath; value = resumeFilePath.split(/[\\/]/).pop() ?? resumeFilePath; }
          break;
        case "cover_letter":
          if (field.kind !== "file") value = answerFor(field.id);
          break;
        default:
          value = null;
      }
    }

    if (value === null || value === "") {
      if (field.required) missingRequired.push(field.id);
      continue;
    }
    if (field.kind === "checkbox") values.push({ fieldId: field.id, value: true });
    else values.push(filePath ? { fieldId: field.id, value, filePath } : { fieldId: field.id, value });
  }
  return { plan: { values }, missingRequired };
}
