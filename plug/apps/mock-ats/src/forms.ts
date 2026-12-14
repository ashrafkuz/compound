// Form specs for each mock apply page. The renderer and the submit validator both read these, so what the
// page asks for and what the server requires never drift apart.
import { jobFeatures, stableNumber, stableUuid, type MockAts, type MockJob } from "./catalog";

export type MockFieldKind = "text" | "email" | "tel" | "url" | "textarea" | "select" | "radio" | "yesno" | "file" | "checkbox";

export interface MockOption { value: string; label: string }

export interface MockField {
  /** Semantic key used in the normalized submission record (tests assert on these). */
  key: string;
  /** POST name. */
  name: string;
  /** DOM id. */
  domId: string;
  label: string;
  kind: MockFieldKind;
  required: boolean;
  options?: MockOption[];
  maxLength?: number;
  section: "standard" | "links" | "education" | "custom" | "eeo";
  placeholder?: string;
  hint?: string;
}

export interface MockForm { ats: MockAts; job: MockJob; fields: MockField[]; captchaField: string | null }

const yesNo = (vals: [string, string] = ["Yes", "No"]): MockOption[] => [{ value: vals[0], label: "Yes" }, { value: vals[1], label: "No" }];

export function whyLabel(firmName: string) {
  return `Why are you interested in ${firmName}? (max 1000 characters)`;
}
export const HOW_HEARD = "How did you hear about us?";
export const WORK_AUTH = "Are you legally authorized to work in the US?";
export const SPONSORSHIP = "Will you now or in the future require sponsorship?";
export const AI_USAGE = "Did you use AI tools to help with this application?";
export const ASSESSMENT_CODE = "Assessment completion code";

// ---------- Greenhouse (job-boards.greenhouse.io, the React board that replaced boards.greenhouse.io) ----------

const GH_GENDER: MockOption[] = [
  { value: "1", label: "Male" }, { value: "2", label: "Female" }, { value: "3", label: "Decline To Self Identify" },
];
const GH_HISPANIC: MockOption[] = [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }, { value: "Decline To Self Identify", label: "Decline To Self Identify" }];
const GH_RACE: MockOption[] = [
  "American Indian or Alaskan Native", "Asian", "Black or African American", "Hispanic or Latino", "White",
  "Native Hawaiian or Other Pacific Islander", "Two or More Races", "Decline To Self Identify",
].map((l, i) => ({ value: String(i + 1), label: l }));
const GH_VETERAN: MockOption[] = [
  { value: "1", label: "I am not a protected veteran" },
  { value: "2", label: "I identify as one or more of the classifications of protected veteran" },
  { value: "3", label: "I don't wish to answer" },
];
const GH_DISABILITY: MockOption[] = [
  { value: "1", label: "Yes, I have a disability, or have had one in the past" },
  { value: "2", label: "No, I do not have a disability and have not had one in the past" },
  { value: "3", label: "I do not want to answer" },
];

function greenhouseForm(job: MockJob): MockForm {
  const f = jobFeatures(job.id);
  const q = (i: number) => `question_${stableNumber(`gh:${job.firm.slug}:${job.id}:${i}`)}`;
  const fields: MockField[] = [
    { key: "first_name", name: "first_name", domId: "first_name", label: "First Name", kind: "text", required: true, section: "standard" },
    { key: "last_name", name: "last_name", domId: "last_name", label: "Last Name", kind: "text", required: true, section: "standard" },
    { key: "email", name: "email", domId: "email", label: "Email", kind: "email", required: true, section: "standard" },
    { key: "phone", name: "phone", domId: "phone", label: "Phone", kind: "tel", required: true, section: "standard" },
    { key: "resume", name: "resume", domId: "resume", label: "Resume/CV", kind: "file", required: true, section: "standard", hint: "Accepted file types: pdf, doc, docx, txt, rtf" },
    { key: "school", name: "school--0", domId: "school--0", label: "School", kind: "text", required: true, section: "education" },
    { key: "grad_year", name: "end-year--0", domId: "end-year--0", label: "End date year", kind: "text", required: true, section: "education", placeholder: "YYYY" },
    { key: "linkedin", name: q(1), domId: q(1), label: "LinkedIn Profile", kind: "text", required: false, section: "custom" },
    { key: "gpa", name: q(2), domId: q(2), label: "Cumulative GPA (if applicable)", kind: "text", required: false, section: "custom" },
    { key: "why_firm", name: q(3), domId: q(3), label: whyLabel(job.firm.name), kind: "textarea", required: true, maxLength: 1000, section: "custom" },
    { key: "how_heard", name: q(4), domId: q(4), label: HOW_HEARD, kind: "text", required: true, section: "custom" },
    { key: "work_auth", name: q(5), domId: q(5), label: WORK_AUTH, kind: "select", required: true, options: yesNo(["1", "0"]), section: "custom" },
    { key: "sponsorship", name: q(6), domId: q(6), label: SPONSORSHIP, kind: "select", required: true, options: yesNo(["1", "0"]), section: "custom" },
  ];
  if (f.aiQuestion) fields.push({ key: "ai_usage", name: q(7), domId: q(7), label: AI_USAGE, kind: "select", required: true, options: yesNo(["1", "0"]), section: "custom" });
  if (f.assessment) fields.push({ key: "assessment_code", name: q(8), domId: q(8), label: ASSESSMENT_CODE, kind: "text", required: true, section: "custom" });
  fields.push(
    { key: "eeo_gender", name: "gender", domId: "gender", label: "Gender", kind: "select", required: false, options: GH_GENDER, section: "eeo" },
    { key: "eeo_hispanic", name: "hispanic_ethnicity", domId: "hispanic_ethnicity", label: "Are you Hispanic/Latino?", kind: "select", required: false, options: GH_HISPANIC, section: "eeo" },
    { key: "eeo_race", name: "race", domId: "race", label: "Race", kind: "select", required: false, options: GH_RACE, section: "eeo" },
    { key: "eeo_veteran", name: "veteran_status", domId: "veteran_status", label: "Veteran Status", kind: "select", required: false, options: GH_VETERAN, section: "eeo" },
    { key: "eeo_disability", name: "disability_status", domId: "disability_status", label: "Disability Status", kind: "select", required: false, options: GH_DISABILITY, section: "eeo" },
  );
  return { ats: "greenhouse", job, fields, captchaField: f.captcha ? "g-recaptcha-response" : null };
}

// ---------- Lever (jobs.lever.co/<company>/<posting>/apply) ----------

const LEVER_DECLINE = "Decline to self-identify";
const opts = (labels: string[]): MockOption[] => labels.map((l) => ({ value: l, label: l }));

function leverForm(job: MockJob): MockForm {
  const f = jobFeatures(job.id);
  const card = stableUuid(`lever-card:${job.firm.slug}`);
  const c = (n: number) => `cards[${card}][field${n}]`;
  const fields: MockField[] = [
    { key: "resume", name: "resume", domId: "resume-upload-input", label: "Resume/CV", kind: "file", required: true, section: "standard" },
    { key: "full_name", name: "name", domId: "", label: "Full name", kind: "text", required: true, section: "standard" },
    { key: "email", name: "email", domId: "", label: "Email", kind: "email", required: true, section: "standard" },
    { key: "phone", name: "phone", domId: "", label: "Phone", kind: "tel", required: true, section: "standard" },
    { key: "location", name: "location", domId: "location-input", label: "Current location", kind: "text", required: false, section: "standard" },
    { key: "org", name: "org", domId: "", label: "Current company", kind: "text", required: false, section: "standard" },
    { key: "linkedin", name: "urls[LinkedIn]", domId: "", label: "LinkedIn URL", kind: "url", required: false, section: "links" },
    { key: "github", name: "urls[GitHub]", domId: "", label: "GitHub URL", kind: "url", required: false, section: "links" },
    { key: "portfolio", name: "urls[Portfolio]", domId: "", label: "Portfolio URL", kind: "url", required: false, section: "links" },
    { key: "school", name: c(0), domId: "", label: "School / University", kind: "text", required: true, section: "custom" },
    { key: "grad_date", name: c(1), domId: "", label: "Expected graduation date (MM/YYYY)", kind: "text", required: true, section: "custom" },
    { key: "gpa", name: c(2), domId: "", label: "GPA", kind: "text", required: false, section: "custom" },
    { key: "why_firm", name: c(3), domId: "", label: whyLabel(job.firm.name), kind: "textarea", required: true, maxLength: 1000, section: "custom" },
    { key: "how_heard", name: c(4), domId: "", label: HOW_HEARD, kind: "text", required: true, section: "custom" },
    { key: "work_auth", name: c(5), domId: "", label: WORK_AUTH, kind: "radio", required: true, options: opts(["Yes", "No"]), section: "custom" },
    { key: "sponsorship", name: c(6), domId: "", label: SPONSORSHIP, kind: "select", required: true, options: opts(["Yes", "No"]), section: "custom" },
  ];
  if (f.aiQuestion) fields.push({ key: "ai_usage", name: c(7), domId: "", label: AI_USAGE, kind: "radio", required: true, options: opts(["Yes", "No"]), section: "custom" });
  if (f.assessment) fields.push({ key: "assessment_code", name: c(8), domId: "", label: ASSESSMENT_CODE, kind: "text", required: true, section: "custom" });
  fields.push(
    { key: "comments", name: "comments", domId: "additional-information", label: "Additional information", kind: "textarea", required: false, section: "custom", placeholder: "Add a cover letter or anything else you want to share." },
    { key: "eeo_gender", name: "eeo[gender]", domId: "", label: "Gender", kind: "select", required: false, options: opts(["Male", "Female", LEVER_DECLINE]), section: "eeo" },
    { key: "eeo_race", name: "eeo[race]", domId: "", label: "Race", kind: "select", required: false, section: "eeo", options: opts([
      "Hispanic or Latino", "White (Not Hispanic or Latino)", "Black or African American (Not Hispanic or Latino)",
      "Native Hawaiian or Other Pacific Islander (Not Hispanic or Latino)", "Asian (Not Hispanic or Latino)",
      "American Indian or Alaska Native (Not Hispanic or Latino)", "Two or More Races (Not Hispanic or Latino)", LEVER_DECLINE,
    ]) },
    { key: "eeo_veteran", name: "eeo[veteran]", domId: "", label: "Veteran status", kind: "select", required: false, options: opts(["I am a veteran", "I am not a veteran", LEVER_DECLINE]), section: "eeo" },
    { key: "eeo_disability", name: "eeo[disability]", domId: "", label: "Disability status", kind: "select", required: false, section: "eeo", options: opts([
      "Yes, I have a disability, or have a history/record of having a disability",
      "No, I don't have a disability, or a history/record of having a disability",
      "I don't wish to answer",
    ]) },
  );
  return { ats: "lever", job, fields, captchaField: f.captcha ? "h-captcha-response" : null };
}

// ---------- Ashby (jobs.ashbyhq.com/<org>/<job>/application) ----------

function ashbyForm(job: MockJob): MockForm {
  const f = jobFeatures(job.id);
  const u = (i: number) => stableUuid(`ashby:${job.firm.slug}:${job.id}:${i}`);
  const fields: MockField[] = [
    { key: "full_name", name: "_systemfield_name", domId: "_systemfield_name", label: "Name", kind: "text", required: true, section: "standard" },
    { key: "email", name: "_systemfield_email", domId: "_systemfield_email", label: "Email", kind: "email", required: true, section: "standard" },
    { key: "phone", name: u(1), domId: u(1), label: "Phone Number", kind: "tel", required: true, section: "standard" },
    { key: "resume", name: "_systemfield_resume", domId: "_systemfield_resume", label: "Resume", kind: "file", required: true, section: "standard" },
    { key: "linkedin", name: u(2), domId: u(2), label: "LinkedIn Profile", kind: "url", required: false, section: "standard" },
    { key: "school", name: u(3), domId: u(3), label: "School", kind: "text", required: true, section: "custom" },
    { key: "grad_date", name: u(4), domId: u(4), label: "Expected Graduation Date (MM/YYYY)", kind: "text", required: true, section: "custom" },
    { key: "gpa", name: u(5), domId: u(5), label: "GPA", kind: "text", required: false, section: "custom", placeholder: "e.g. 3.5" },
    { key: "why_firm", name: u(6), domId: u(6), label: whyLabel(job.firm.name), kind: "textarea", required: true, maxLength: 1000, section: "custom" },
    { key: "how_heard", name: u(7), domId: u(7), label: HOW_HEARD, kind: "text", required: true, section: "custom" },
    { key: "work_auth", name: u(8), domId: u(8), label: WORK_AUTH, kind: "yesno", required: true, options: opts(["Yes", "No"]), section: "custom" },
    { key: "sponsorship", name: u(9), domId: u(9), label: SPONSORSHIP, kind: "yesno", required: true, options: opts(["Yes", "No"]), section: "custom" },
  ];
  if (f.aiQuestion) fields.push({ key: "ai_usage", name: u(10), domId: u(10), label: AI_USAGE, kind: "yesno", required: true, options: opts(["Yes", "No"]), section: "custom" });
  if (f.assessment) fields.push({ key: "assessment_code", name: u(11), domId: u(11), label: ASSESSMENT_CODE, kind: "text", required: true, section: "custom" });
  const decline = "Decline to self-identify";
  fields.push(
    { key: "eeo_gender", name: "_systemfield_eeoc_gender", domId: "_systemfield_eeoc_gender", label: "Gender", kind: "radio", required: false, options: opts(["Male", "Female", "Non-binary", decline]), section: "eeo" },
    { key: "eeo_race", name: "_systemfield_eeoc_race", domId: "_systemfield_eeoc_race", label: "Race", kind: "radio", required: false, section: "eeo", options: opts([
      "Hispanic or Latino", "White", "Black or African American", "Asian", "American Indian or Alaska Native",
      "Native Hawaiian or Other Pacific Islander", "Two or More Races", decline,
    ]) },
    { key: "eeo_veteran", name: "_systemfield_eeoc_veteran_status", domId: "_systemfield_eeoc_veteran_status", label: "Veteran Status", kind: "radio", required: false, section: "eeo", options: opts([
      "I am a protected veteran", "I am not a protected veteran", "I don't wish to answer",
    ]) },
    { key: "eeo_disability", name: "_systemfield_eeoc_disability_status", domId: "_systemfield_eeoc_disability_status", label: "Disability Status", kind: "radio", required: false, section: "eeo", options: opts([
      "Yes, I have a disability (or previously had a disability)", "No, I do not have a disability", "I do not want to answer",
    ]) },
  );
  return { ats: "ashby", job, fields, captchaField: f.captcha ? "cf-turnstile-response" : null };
}

export function buildForm(job: MockJob): MockForm {
  if (job.ats === "greenhouse") return greenhouseForm(job);
  if (job.ats === "lever") return leverForm(job);
  return ashbyForm(job);
}

export interface UploadedFile { field: string; filename: string; size: number; contentType: string }

/** Validate a parsed POST body against the form. Returns error messages (empty = valid). */
export function validate(form: MockForm, fields: Record<string, string | string[]>, files: UploadedFile[]): string[] {
  const errors: string[] = [];
  for (const fd of form.fields) {
    if (fd.kind === "file") {
      const file = files.find((x) => x.field === fd.name);
      if (fd.required && (!file || file.size === 0)) errors.push(`${fd.label} is required.`);
      continue;
    }
    const raw = fields[fd.name];
    const v = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
    if (fd.required && !v.trim()) { errors.push(`${fd.label} is required.`); continue; }
    if (v && fd.maxLength && v.length > fd.maxLength) errors.push(`${fd.label} must be ${fd.maxLength} characters or fewer.`);
    if (v && fd.options && !fd.options.some((o) => o.value === v)) errors.push(`${fd.label} has an invalid choice.`);
    if (v && fd.kind === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) errors.push(`${fd.label} is not a valid email.`);
  }
  if (form.captchaField && !String(fields[form.captchaField] ?? "").trim()) errors.push("Please complete the CAPTCHA.");
  return errors;
}

/** Semantic view of a submission: option values become their labels, keyed by MockField.key. */
export function normalize(form: MockForm, fields: Record<string, string | string[]>, files: UploadedFile[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const fd of form.fields) {
    if (fd.kind === "file") {
      const file = files.find((x) => x.field === fd.name);
      if (file) out[fd.key] = file.filename;
      continue;
    }
    const raw = fields[fd.name];
    const v = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
    if (!v) continue;
    out[fd.key] = fd.options?.find((o) => o.value === v)?.label ?? v;
  }
  return out;
}
