// LLM fallback for fields the rules can't map. Fast tier, confidence-gated: anything under
// LIMITS.formReaderConfidenceThreshold (0.9) is never filled from the profile and goes to the student.
import { z } from "zod/v4";
import { getLlm, LIMITS, type LlmClient, type ProfileKey } from "@plug/core";

export const PROFILE_KEYS = [
  "first_name", "last_name", "preferred_name", "full_name", "email", "phone", "school", "degree", "major",
  "grad_month", "grad_year", "grad_date", "gpa", "linkedin", "github", "website", "location",
  "work_auth_us", "sponsorship_now", "sponsorship_future", "resume", "cover_letter",
  "eeo_gender", "eeo_race", "eeo_veteran", "eeo_disability", "eeo_lgbtq", "how_heard", "custom",
] as const satisfies readonly ProfileKey[];

export const MAP_FIELDS_TASK = "ats.mapFields";

export interface UnknownField { id: string; label: string; kind: string; options?: string[]; section?: string }
export interface MappedField { id: string; profileKey: ProfileKey; confidence: number }

export const mapFieldsSchema = z.object({
  fields: z.array(z.object({
    id: z.string(),
    profileKey: z.enum(PROFILE_KEYS),
    confidence: z.number().min(0).max(1),
  })),
});

const SYSTEM = `You map job application form fields to a student's profile keys.
Return one entry per field id. Use "custom" for any question that needs a written or judgment answer, and for anything you are not sure about.
Confidence is your probability that the mapping is exactly right. Never guess work authorization, sponsorship or demographic (EEO) fields from context: only map them when the label clearly asks for that.
Allowed keys: ${PROFILE_KEYS.join(", ")}.`;

/** Map unknown fields with the LLM. Returns one entry per input field (missing ids come back as custom/0). */
export async function mapUnknownFields(fields: UnknownField[], llm: LlmClient = getLlm()): Promise<MappedField[]> {
  if (!fields.length) return [];
  const input = { fields: fields.map((f) => ({ id: f.id, label: f.label.slice(0, 300), kind: f.kind, options: f.options?.slice(0, 20), section: f.section })) };
  const { data } = await llm.json({
    task: MAP_FIELDS_TASK,
    tier: "fast",
    system: SYSTEM,
    prompt: `Fields:\n${JSON.stringify(input.fields, null, 2)}`,
    schema: mapFieldsSchema,
    maxTokens: 2000,
    input,
  });
  return fields.map((f) => {
    const hit = data.fields.find((x) => x.id === f.id);
    return hit ? { id: f.id, profileKey: hit.profileKey, confidence: hit.confidence } : { id: f.id, profileKey: "custom", confidence: 0 };
  });
}

export function isConfident(confidence: number): boolean {
  return confidence >= LIMITS.formReaderConfidenceThreshold;
}
