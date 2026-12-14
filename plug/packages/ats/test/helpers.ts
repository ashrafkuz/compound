import { fileURLToPath } from "node:url";
import path from "node:path";
import type { FormSchema } from "@plug/core";

export const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));
export const RESUME_PDF = path.join(FIXTURES, "Maya_Testwell_Resume.pdf");

/** Synthetic drafted answers for the custom questions of a form (what the humanizer would hand the filler). */
export function fakeAnswers(form: FormSchema, firmName = "the firm"): Array<{ fieldId: string; answer: string }> {
  const out: Array<{ fieldId: string; answer: string }> = [];
  for (const f of form.fields) {
    if (f.profileKey === "how_heard") out.push({ fieldId: f.id, answer: "Berkeley career fair" });
    else if (f.profileKey === "custom" && /why/i.test(f.label)) {
      out.push({ fieldId: f.id, answer: `I did my uncle's restaurant books in high school and joined the investment club my first week at Berkeley. I want to see how ${firmName} thinks about the same questions at a much bigger scale.` });
    } else if (f.profileKey === "custom" && /\bAI\b/.test(f.label)) {
      // A drafter must never produce this, but even if it did the fill plan has to drop it.
      out.push({ fieldId: f.id, answer: "No" });
    }
  }
  return out;
}
