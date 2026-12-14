/** Minimal deterministic stylometry, used only when @plug/humanizer isn't available. */
import type { VoiceInterview, VoiceProfile } from "@plug/core";

const STRICT_RULES = ["No em dashes", "No lists of three", 'No "not X but Y" contrasts', "No stacked punchy one-liners"];

export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length > 0 && s.length > 1);
}

function mean(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function fallbackVoiceProfile(input: { samples: string[]; interview: VoiceInterview; personalRules?: string[]; strict?: boolean }): VoiceProfile {
  const all = [...input.samples, input.interview.whyIndustry ?? "", input.interview.ledSomething ?? "", input.interview.proudOf ?? ""].filter(Boolean);
  const text = all.join("\n\n");
  const sents = sentences(text);
  const lens = sents.map((s) => s.split(/\s+/).length);
  const m = mean(lens);
  const sd = Math.sqrt(mean(lens.map((l) => (l - m) ** 2)));
  const n = Math.max(1, sents.length);
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const contractions = words.filter((w) => /'(s|t|re|ve|ll|d|m)$/.test(w)).length;
  const freq = new Map<string, number>();
  const STOP = new Set("the a an and or but to of in on for with at by from i my me we our it is was were be been this that so as".split(" "));
  for (const w of words) if (w.length > 3 && !STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const favorites = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
  const iRate = words.filter((w) => w === "i").length / Math.max(1, words.length);
  const rules = [...new Set([...(input.personalRules ?? []), ...(input.strict ? STRICT_RULES : [])])];
  const story = [
    input.interview.whyIndustry && { title: "Why this industry", text: input.interview.whyIndustry, source: "interview_why_industry" },
    input.interview.ledSomething && { title: "A time you led something", text: input.interview.ledSomething, source: "interview_led" },
    input.interview.proudOf && { title: "Something you're proud of", text: input.interview.proudOf, source: "interview_proud" },
  ].filter(Boolean) as VoiceProfile["storyBank"];
  return {
    rhythm: { meanSentenceLen: Math.round(m * 10) / 10, sdSentenceLen: Math.round(sd * 10) / 10, shortSentenceRate: lens.filter((l) => l <= 6).length / n, meanParagraphSentences: n / Math.max(1, all.length) },
    punctuation: {
      commasPerSentence: count(/,/g) / n, semicolonRate: count(/;/g) / n, colonRate: count(/:/g) / n, parenRate: count(/\(/g) / n,
      questionRate: count(/\?/g) / n, contractionRate: contractions / n, oxfordComma: null,
    },
    register: { formality: contractions / n > 0.3 ? 2 : contractions / n > 0.1 ? 3 : 4, iRate, openers: ["fact"] },
    vocabulary: { readingLevel: Math.min(16, Math.max(6, Math.round(m * 0.6))), favoriteWords: favorites, neverWords: [], spelling: /colour|organis|favour/.test(text) ? "british" : "american" },
    storyBank: story,
    personalRules: rules,
    strict: Boolean(input.strict),
    exemplars: input.samples.slice(0, 3).map((s) => s.slice(0, 400)),
  };
}
