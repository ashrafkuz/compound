// Deterministic offline handlers for the sources LLM tasks. They read req.input, never the prompt.
import { registerFakeHandler } from "@plug/core";
import { classYearsFor, eligibilityGroupsFor, isRelevantTitle, programTypeFor, trackFor, workAuthRuleFor, type ClassifyOutput } from "./classify";
import type { ExtractOutput, PageContent } from "./extract";

registerFakeHandler("sources.classify", (req) => {
  const i = req.input as { title: string; description?: string; department?: string | null };
  const text = i.description ?? "";
  const relevant = /\b(internship|intern program|summer program)\b/i.test(text) && /\b(undergraduate|students?|rising)\b/i.test(text);
  const out: ClassifyOutput = {
    relevant,
    programType: programTypeFor(i.title, text).type,
    track: trackFor(i.title, i.department ?? "", text),
    classYears: classYearsFor(i.title, text).classYears,
    workAuthRule: workAuthRuleFor(text),
    eligibilityGroups: eligibilityGroupsFor(i.title, text),
    confidence: relevant ? 0.7 : 0.3,
  };
  return out;
});

const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE = `${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)`;
const CITIES = ["New York", "San Francisco", "Chicago", "Boston", "Los Angeles", "Houston", "Dallas", "Charlotte", "Seattle", "Washington", "Atlanta", "Menlo Park", "Palo Alto", "Remote", "Virtual"];

function findDate(text: string, cue: RegExp): string | null {
  const re = new RegExp(`(?:${cue.source})[^.]{0,40}?${DATE}`, "i");
  const m = text.match(re);
  if (!m) return null;
  const d = new Date(`${m[1]} ${m[2]}, ${m[3]} 12:00:00 UTC`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

registerFakeHandler("sources.extractPage", (req) => {
  const page = req.input as PageContent & { firmName: string | null };
  const firmName = page.firmName ?? page.siteName ?? new URL(page.url).hostname.replace(/^www\./, "").split(".")[0]!;
  const programs: ExtractOutput["programs"] = [];
  const seen = new Set<string>();
  for (const h of page.headings) {
    if (!isRelevantTitle(h.text) || seen.has(h.text.toLowerCase())) continue;
    seen.add(h.text.toLowerCase());
    const body = h.following;
    const { type, strong } = programTypeFor(h.text, body);
    const opensAt = findDate(body, /open(?:s|ing)?|launch(?:es)?|available/);
    const closesAt = findDate(body, /deadline|close[sd]?|due|until|by/);
    const apply = page.links.find((l) => /apply/i.test(l.text) && body.toLowerCase().includes(l.text.toLowerCase()))
      ?? page.links.find((l) => l.text.toLowerCase().includes(h.text.toLowerCase().slice(0, 20)));
    let confidence = strong ? 0.75 : 0.55;
    if (opensAt || closesAt) confidence += 0.05;
    programs.push({
      firmName, title: h.text, programType: type, track: trackFor(h.text, "", body),
      locations: CITIES.filter((c) => body.includes(c)), classYears: classYearsFor(h.text, body).classYears,
      eligibilityGroups: eligibilityGroupsFor(h.text, body), workAuthRule: workAuthRuleFor(body),
      opensAt, closesAt, rolling: /rolling/i.test(body), applyUrl: apply?.href ?? null, description: body.slice(0, 600) || null, confidence,
    });
  }
  return { programs };
});
