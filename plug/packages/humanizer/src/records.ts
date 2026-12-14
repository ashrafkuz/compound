// The student's records as a flat list of (source pointer, text). Evidence selection and the fact
// checker both read from here, so a fact the drafter uses always has a pointer back to its field.
import type { StudentContext } from "@plug/core";

export interface RecordEntry {
  source: string;
  text: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m?: number | null) => (m && m >= 1 && m <= 12 ? MONTHS[m - 1]! : null);

export function studentRecords(ctx: StudentContext): RecordEntry[] {
  const out: RecordEntry[] = [];
  const add = (source: string, text: unknown) => {
    if (text === null || text === undefined || text === "") return;
    out.push({ source, text: String(text) });
  };
  const p = ctx.profile;
  add("profile.name", `${p.firstName} ${p.lastName}`);
  add("profile.preferredName", p.preferredName);
  add("profile.school", p.school);
  p.majors.forEach((m, i) => add(`profile.majors[${i}]`, m));
  p.minors.forEach((m, i) => add(`profile.minors[${i}]`, m));
  add("profile.gpa", p.gpa);
  add("profile.graduation", `${monthName(p.gradMonth) ?? ""} ${p.gradYear}`.trim());
  add("profile.locationCity", p.locationCity);
  p.preferredCities.forEach((c, i) => add(`profile.preferredCities[${i}]`, c));

  const r = ctx.resume;
  if (r) {
    add("resume.name", r.name);
    r.education.forEach((e, i) => {
      add(`resume.education[${i}]`, [e.school, e.degree, e.major, e.gradYear, e.gpa != null ? `GPA ${e.gpa}` : null].filter(Boolean).join(", "));
      (e.details ?? []).forEach((d, j) => add(`resume.education[${i}].details[${j}]`, d));
    });
    r.experience.forEach((e, i) => {
      add(`resume.experience[${i}]`, [e.title, e.org, e.location, e.start, e.end].filter(Boolean).join(", "));
      e.bullets.forEach((b, j) => add(`resume.experience[${i}].bullets[${j}]`, b));
    });
    r.leadership.forEach((e, i) => {
      add(`resume.leadership[${i}]`, [e.title, e.org, e.start, e.end].filter(Boolean).join(", "));
      e.bullets.forEach((b, j) => add(`resume.leadership[${i}].bullets[${j}]`, b));
    });
    r.skills.forEach((s, i) => add(`resume.skills[${i}]`, s));
    r.awards.forEach((a, i) => add(`resume.awards[${i}]`, a));
  }
  for (const k of ["whyIndustry", "ledSomething", "proudOf"] as const) add(`interview.${k}`, ctx.interview?.[k]);
  ctx.writingSamples.forEach((s, i) => add(`writingSamples[${i}]`, s));
  return out;
}

/** Strip notes like "(synthetic)" from org names before they go into prose. */
export function cleanOrg(org: string): string {
  return org.replace(/\s*\((?:synthetic|fictional|test)\)\s*/gi, " ").replace(/\s+/g, " ").trim();
}
