import type { VoiceProfile } from "@plug/core";

/** The voice profile in plain words, for the "How Plug writes for you" page. */
export function describeVoice(v: VoiceProfile): string[] {
  const out: string[] = [];
  const mean = Math.round(v.rhythm.meanSentenceLen);
  if (mean) out.push(`Your sentences run about ${mean} words${v.rhythm.shortSentenceRate > 0.15 ? ", and you drop in short ones now and then" : ""}.`);
  const c = v.punctuation.contractionRate;
  out.push(c > 0.4 ? "You use contractions a lot (don't, I'm, it's), so Plug does too." : c > 0.1 ? "You use some contractions. Plug matches that." : "You mostly write words out in full (do not, I am).");
  const marks = [v.punctuation.parenRate > 0.05 && "parentheses", v.punctuation.semicolonRate > 0.03 && "semicolons", v.punctuation.colonRate > 0.03 && "colons", v.punctuation.questionRate > 0.05 && "questions"].filter(Boolean) as string[];
  if (marks.length) out.push(`You like ${marks.join(" and ")}, so drafts use them where they fit.`);
  out.push(v.register.formality <= 2 ? "Your tone is relaxed and direct." : v.register.formality >= 4 ? "Your tone leans formal." : "Your tone sits between casual and formal.");
  if (v.vocabulary.favoriteWords.length) out.push(`Words you reach for: ${v.vocabulary.favoriteWords.slice(0, 6).join(", ")}.`);
  if (v.vocabulary.spelling === "british") out.push("You use British spelling.");
  if (v.storyBank.length) out.push(`Stories Plug can tell in your words: ${v.storyBank.map((s) => s.title.toLowerCase()).join("; ")}.`);
  return out;
}

export const STRICT_PRESET = ["No em dashes", "No lists of three", 'No "not X but Y" contrasts', "No stacked punchy one-liners"];
