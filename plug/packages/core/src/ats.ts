// ATS adapter contracts (docs/02 section 5).

export type FieldKind = "text" | "textarea" | "email" | "tel" | "url" | "select" | "radio" | "checkbox" | "file" | "date" | "number";

export type ProfileKey =
  | "first_name" | "last_name" | "preferred_name" | "full_name" | "email" | "phone" | "school" | "degree" | "major"
  | "grad_month" | "grad_year" | "grad_date" | "gpa" | "linkedin" | "github" | "website" | "location"
  | "work_auth_us" | "sponsorship_now" | "sponsorship_future" | "resume" | "cover_letter"
  | "eeo_gender" | "eeo_race" | "eeo_veteran" | "eeo_disability" | "eeo_lgbtq" | "how_heard" | "custom";

export interface FormField {
  id: string; // stable selector key within the adapter
  label: string;
  kind: FieldKind;
  required: boolean;
  options?: string[];
  maxLength?: number;
  /** Adapter's best guess of which profile value this is; "custom" means a question to draft. */
  profileKey: ProfileKey;
  confidence: number;
  section?: "standard" | "custom" | "eeo";
}

export interface FormSchema {
  ats: string;
  url: string;
  title?: string;
  fields: FormField[];
}

export interface FillValue { fieldId: string; value: string | string[] | boolean; filePath?: string }
export interface FillPlan { values: FillValue[] }
export interface FillResult { filled: string[]; missingRequired: string[]; errors: string[] }
export interface SubmitResult { ok: boolean; error?: string }
export interface Confirmation { kind: "page" | "email"; text: string; url?: string; capturedAt: string }

export type BlockerKind = "account_wall" | "captcha" | "assessment" | "login" | "video_interview" | "unknown_form";
export interface Blocker { kind: BlockerKind; message: string }
