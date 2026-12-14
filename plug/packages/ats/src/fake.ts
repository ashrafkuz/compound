// Deterministic offline handler for the form reader (tests and keyless local dev).
import { registerFakeHandler, type ProfileKey } from "@plug/core";
import { MAP_FIELDS_TASK } from "./formReader";

const SYNONYMS: Array<[RegExp, ProfileKey]> = [
  [/given name|forename/i, "first_name"],
  [/surname|family name/i, "last_name"],
  [/e-?mail address|contact email/i, "email"],
  [/mobile|cell|telephone|contact number/i, "phone"],
  [/alma mater|institution|university attended|college attended/i, "school"],
  [/field of study|area of study|concentration/i, "major"],
  [/expected (completion|graduation)|graduation (term|date)/i, "grad_date"],
  [/cumulative (gpa|grade)/i, "gpa"],
  [/linked-?in/i, "linkedin"],
  [/personal site|homepage|portfolio/i, "website"],
  [/postal|zip|city of residence|home city/i, "location"],
];

registerFakeHandler(MAP_FIELDS_TASK, (req) => {
  const input = (req.input ?? { fields: [] }) as { fields: Array<{ id: string; label: string; kind: string }> };
  return {
    fields: input.fields.map((f) => {
      for (const [re, key] of SYNONYMS) if (re.test(f.label)) return { id: f.id, profileKey: key, confidence: 0.92 };
      const question = f.kind === "textarea" || /\?/.test(f.label);
      // Not sure what this is: hand it to the drafter/student, never fill it from the profile.
      return { id: f.id, profileKey: "custom" as ProfileKey, confidence: question ? 0.6 : 0.4 };
    }),
  };
});
