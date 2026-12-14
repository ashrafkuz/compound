/** Heuristic resume parser used only when the LLM parser (@plug/humanizer) is unavailable. */
import type { ResumeParsed } from "@plug/core";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

type Section = "header" | "education" | "experience" | "leadership" | "skills" | "awards" | "links" | "other";

function sectionOf(line: string): Section | null {
  const l = line.toLowerCase().replace(/[^a-z &]/g, "").trim();
  if (l.length > 40) return null;
  if (/^education/.test(l)) return "education";
  if (/^(work |professional )?experience|^employment/.test(l)) return "experience";
  if (/^(leadership|activities|leadership & activities|leadership and activities|extracurricular)/.test(l)) return "leadership";
  if (/^(skills|technical skills|skills & interests|skills and interests)/.test(l)) return "skills";
  if (/^(awards|honors|honors & awards|awards & honors)/.test(l)) return "awards";
  if (/^links/.test(l)) return "links";
  return null;
}

function monthYear(s: string): { month?: number; year?: number } {
  const m = s.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})/);
  if (m) return { month: MONTHS.indexOf(m[1]!) + 1, year: Number(m[2]) };
  const y = s.match(/\b(20\d{2})\b/);
  return y ? { year: Number(y[1]) } : {};
}

const BULLET = /^[-*•▪●]\s*/;

export function parseResumeText(text: string): ResumeParsed {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ResumeParsed = { education: [], experience: [], leadership: [], skills: [], awards: [], links: [] };
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  if (email) out.email = email;
  const phone = text.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0];
  if (phone) out.phone = phone;
  for (const url of text.match(/https?:\/\/[^\s|,]+|(?:linkedin\.com|github\.com)\/[^\s|,]+/gi) ?? []) {
    const label = /linkedin/i.test(url) ? "LinkedIn" : /github/i.test(url) ? "GitHub" : "Website";
    out.links.push({ label, url: url.startsWith("http") ? url : `https://${url}` });
  }
  const first = lines[0];
  if (first && /^[A-Za-z][A-Za-z.'-]+(\s+[A-Za-z][A-Za-z.'-]+){1,3}$/.test(first) && !sectionOf(first)) out.name = first;

  let section: Section = "header";
  type Entry = { org: string; title: string; start?: string; end?: string; bullets: string[] };
  let current: Entry | null = null;
  for (const line of lines.slice(out.name ? 1 : 0)) {
    const s = sectionOf(line);
    if (s) { section = s; current = null; continue; }
    if (section === "education") {
      const edu = out.education[out.education.length - 1];
      if (!edu || /university|college|institute|school/i.test(line)) {
        const parts = line.split(/\s*[|]\s*/);
        out.education.push({ school: parts[0]!, details: [] });
        const when = monthYear(line);
        if (when.year) Object.assign(out.education[out.education.length - 1]!, { gradYear: when.year, gradMonth: when.month });
        continue;
      }
      const gpa = line.match(/GPA[:\s]*([0-4]\.\d{1,2})/i);
      if (gpa) edu.gpa = Number(gpa[1]);
      const deg = line.match(/\b(B\.?A\.?|B\.?S\.?|Bachelor of [A-Za-z]+)\b[,\s]*(?:in\s+)?([A-Za-z &]+)?/);
      if (deg && !edu.degree) { edu.degree = deg[1]!.replace(/\./g, ""); if (deg[2]) edu.major = deg[2].replace(/\s*(GPA|Expected).*$/i, "").trim(); }
      const when = monthYear(line);
      if (when.year && !edu.gradYear) { edu.gradYear = when.year; edu.gradMonth = when.month; }
      edu.details = [...(edu.details ?? []), line.replace(BULLET, "")];
      continue;
    }
    if (section === "experience" || section === "leadership") {
      const list = section === "experience" ? out.experience : out.leadership;
      if (BULLET.test(line) && current) { current.bullets.push(line.replace(BULLET, "")); continue; }
      const parts = line.split(/\s*[|]\s*|\s+-\s+(?=[A-Z])/);
      const dates = parts.find((p) => /\b(19|20)\d{2}\b|present/i.test(p));
      const [start, end] = dates ? dates.split(/\s*(?:-|to|–)\s*/) : [];
      current = { org: parts[0] ?? line, title: parts[1] && parts[1] !== dates ? parts[1] : "", start, end, bullets: [] };
      list.push(current);
      continue;
    }
    if (section === "skills") {
      out.skills.push(...line.replace(/^[A-Za-z ]+:\s*/, "").split(/\s*[,;]\s*/).filter(Boolean));
      continue;
    }
    if (section === "awards") { out.awards.push(line.replace(BULLET, "")); continue; }
  }
  return out;
}
