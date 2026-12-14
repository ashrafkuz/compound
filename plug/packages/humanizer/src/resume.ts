// Resume parsing. PDFs go to Claude as a base64 document block; DOCX and text are extracted locally and
// sent as text. The fake LLM handler parses with heuristics (parseResumeText) so keyless dev works.
import { z } from "zod/v4";
import { getLlm, LIMITS, type LlmClient, type CostMeter, type ResumeParsed } from "@plug/core";
import { RESUME_SYSTEM, resumePrompt } from "./prompts";

const Dated = { start: z.string().optional(), end: z.string().optional() };
export const ResumeSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  education: z.array(
    z.object({
      school: z.string(),
      degree: z.string().optional(),
      major: z.string().optional(),
      gradMonth: z.number().int().min(1).max(12).optional(),
      gradYear: z.number().int().min(1950).max(2100).optional(),
      gpa: z.number().min(0).max(5).optional(),
      details: z.array(z.string()).optional(),
    }),
  ),
  experience: z.array(z.object({ org: z.string(), title: z.string(), location: z.string().optional(), ...Dated, bullets: z.array(z.string()) })),
  leadership: z.array(z.object({ org: z.string(), title: z.string(), ...Dated, bullets: z.array(z.string()) })),
  skills: z.array(z.string()),
  awards: z.array(z.string()),
  links: z.array(z.object({ label: z.string(), url: z.string() })),
});

export class ResumeError extends Error {}

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function kindOf(file: { mime: string; filename: string; data: Buffer }): "pdf" | "docx" | "text" {
  const name = file.filename.toLowerCase();
  if (file.mime === PDF || name.endsWith(".pdf") || file.data.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (file.mime === DOCX || name.endsWith(".docx")) return "docx";
  if (file.mime.startsWith("text/") || /\.(?:txt|md)$/.test(name)) return "text";
  throw new ResumeError(`Unsupported resume file type: ${file.mime || file.filename}. Upload a PDF, DOCX or text file.`);
}

export async function docxText(data: Buffer): Promise<string> {
  const mammoth = (await import("mammoth")).default as { extractRawText(o: { buffer: Buffer }): Promise<{ value: string }> };
  const { value } = await mammoth.extractRawText({ buffer: data });
  return value;
}

/** Text from a PDF: unpdf (pdf.js) first, then a regex over uncompressed text streams. */
export async function pdfText(data: Buffer | Uint8Array): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    const t = Array.isArray(text) ? text.join("\n") : text;
    if (t.trim()) return t;
  } catch {
    // fall through to the raw parser
  }
  return rawPdfText(Buffer.from(data));
}

function unescapePdf(s: string) {
  return s.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_m, c: string) => {
    if (/^\d/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" } as Record<string, string>)[c] ?? c;
  });
}

export function rawPdfText(data: Buffer): string {
  const src = data.toString("latin1");
  const lines: string[] = [];
  for (const block of src.match(/BT[\s\S]*?ET/g) ?? []) {
    let line = "";
    for (const m of block.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|T\*|Td|TD|'/g)) {
      const tok = m[0];
      if (/Tj$/.test(tok)) line += unescapePdf(tok.slice(1, tok.lastIndexOf(")")));
      else if (/TJ$/.test(tok)) line += [...tok.matchAll(/\((?:\\.|[^\\)])*\)/g)].map((x) => unescapePdf(x[0].slice(1, -1))).join("");
      else if (line) {
        lines.push(line);
        line = "";
      }
    }
    if (line) lines.push(line);
  }
  return lines.join("\n");
}

// ---------- heuristic parser (fake LLM, and a sanity fallback) ----------

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE_RE = new RegExp(`(?:${MONTH_RE}\\.?\\s+)?(?:19|20)\\d{2}|present|current|now`, "gi");
const RANGE_RE = new RegExp(`((?:${MONTH_RE}\\.?\\s+)?(?:19|20)\\d{2})\\s*(?:-|–|—|to)\\s*((?:${MONTH_RE}\\.?\\s+)?(?:19|20)\\d{2}|present|current|now)`, "i");
const SECTION: Array<[RegExp, string]> = [
  [/^(?:education|academics?)$/i, "education"],
  [/^(?:(?:work |professional |relevant )?experience|employment|work history)$/i, "experience"],
  [/^(?:leadership(?: (?:&|and) (?:activities|involvement))?|activities|extracurriculars?|involvement|campus involvement|leadership experience)$/i, "leadership"],
  [/^(?:skills?(?: (?:&|and) (?:interests|languages))?|technical skills|languages|skills & tools)$/i, "skills"],
  [/^(?:awards?|honors?(?: (?:&|and) awards)?|awards (?:&|and) honors|achievements)$/i, "awards"],
  [/^(?:projects?)$/i, "leadership"],
];
const BULLET = /^\s*(?:[-*•●▪◦‣–]|•)\s*/;

function ym(s: string | undefined): string | undefined {
  if (!s) return undefined;
  if (/present|current|now/i.test(s)) return "present";
  const y = /(?:19|20)\d{2}/.exec(s)?.[0];
  if (!y) return undefined;
  const m = new RegExp(MONTH_RE, "i").exec(s)?.[0];
  const mm = m ? MONTHS[m.slice(0, m.toLowerCase().startsWith("sept") ? 4 : 3).toLowerCase()] : undefined;
  return mm ? `${y}-${String(mm).padStart(2, "0")}` : y;
}

function splitHeader(line: string): { parts: string[]; start?: string; end?: string } {
  const range = RANGE_RE.exec(line);
  let rest = line;
  let start: string | undefined;
  let end: string | undefined;
  if (range) {
    start = ym(range[1]);
    end = ym(range[2]);
    rest = line.replace(range[0], " ");
  } else {
    const single = new RegExp(`(?:${MONTH_RE}\\.?\\s+)?(?:19|20)\\d{2}`, "i").exec(line);
    if (single) {
      end = ym(single[0]);
      rest = line.replace(single[0], " ");
    }
  }
  const parts = rest
    .split(/\s*(?:\||\t| {2,}|—|–| - |·|,(?=\s+[A-Z][a-z]+,?\s+[A-Z]{2}\b))\s*/)
    .map((p) => p.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, ""))
    .filter(Boolean);
  return { parts, start, end };
}

const LOCATION = /^[A-Z][A-Za-z .'-]+,\s*(?:[A-Z]{2}|[A-Z][a-z]+)$|^remote$/i;

export function parseResumeText(text: string): ResumeParsed {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim());
  const out: ResumeParsed = { education: [], experience: [], leadership: [], skills: [], awards: [], links: [] };
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(text)?.[0];
  const phone = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.exec(text)?.[0];
  if (email) out.email = email;
  if (phone) out.phone = phone;
  for (const m of text.matchAll(/\b(?:https?:\/\/)?(?:www\.)?((?:linkedin\.com|github\.com)\/[\w\-/]+)/gi)) {
    out.links.push({ label: m[1]!.startsWith("linkedin") ? "LinkedIn" : "GitHub", url: `https://${m[1]}` });
  }
  const first = lines[0]?.trim();
  if (first && !/@|\d{3}/.test(first) && first.split(/\s+/).length <= 5) out.name = first;

  let section: string | null = null;
  type Entry = { header: string[]; start?: string; end?: string; bullets: string[]; lines: string[] };
  const entries: Record<string, Entry[]> = { education: [], experience: [], leadership: [] };
  let cur: Entry | null = null;
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    const sec = SECTION.find(([re]) => re.test(line.replace(/[:]+$/, "")));
    if (sec) {
      section = sec[1];
      cur = null;
      continue;
    }
    if (!section) continue;
    if (section === "skills") {
      const body = line.replace(BULLET, "").replace(/^(?:skills|languages|technical|tools|software|interests)\s*:\s*/i, "");
      out.skills.push(...body.split(/\s*[,;|•]\s*/).map((s) => s.trim()).filter((s) => s && s.length < 40));
      continue;
    }
    if (section === "awards") {
      out.awards.push(line.replace(BULLET, "").trim());
      continue;
    }
    const list = entries[section]!;
    if (BULLET.test(raw) || (cur && cur.header.length >= 2 && section !== "education" && /^[a-z]/.test(line))) {
      if (!cur) {
        cur = { header: [], bullets: [], lines: [] };
        list.push(cur);
      }
      cur.bullets.push(line.replace(BULLET, "").trim());
      continue;
    }
    const h = splitHeader(line);
    if (!cur || cur.bullets.length || (section !== "education" && cur.header.length >= 2)) {
      cur = { header: [], bullets: [], lines: [] };
      list.push(cur);
    }
    cur.header.push(...h.parts);
    cur.lines.push(line);
    cur.start ??= h.start;
    if (h.end) cur.end = h.end;
  }

  for (const e of entries.education!) {
    const all = e.lines.join(" | ");
    const school = e.header.find((p) => /universit|college|school|institute|academy/i.test(p)) ?? e.header[0];
    if (!school) continue;
    const gpa = /gpa[:\s]*([0-4]\.\d{1,2})/i.exec(all)?.[1];
    const degM = /\b(B\.?A\.?|B\.?S\.?|BA|BS|Bachelor of (?:Arts|Science)|B\.?Eng\.?|M\.?S\.?|MBA)(?![A-Za-z])(?:,?\s*(?:in\s+)?([A-Z][A-Za-z &]+?))?(?=\s*(?:\||,|;|$|\(|minor|expected|gpa))/i.exec(all);
    const majorM = /\b(?:major|majoring in|concentration)[:\s]+([A-Z][A-Za-z &]+?)(?=\s*(?:\||,|;|$|\(|minor|gpa))/i.exec(all);
    const grad = e.end && e.end !== "present" ? e.end : undefined;
    const edu: ResumeParsed["education"][number] = { school: school.replace(/\s*,\s*[A-Z]{2}$/, "").trim() };
    if (degM) edu.degree = degM[1]!.trim();
    const major = majorM?.[1] ?? degM?.[2];
    if (major) edu.major = major.trim();
    if (grad) {
      edu.gradYear = Number(grad.slice(0, 4));
      if (grad.length > 4) edu.gradMonth = Number(grad.slice(5, 7));
    }
    if (gpa) edu.gpa = Number(gpa);
    if (e.bullets.length) edu.details = e.bullets;
    out.education.push(edu);
  }
  const roles = (list: Entry[]) =>
    list
      .filter((e) => e.header.length)
      .map((e) => {
        const parts = e.header.filter((p) => !LOCATION.test(p));
        const location = e.header.find((p) => LOCATION.test(p));
        const [org, title] = parts.length >= 2 ? [parts[0]!, parts[1]!] : [parts[0] ?? "", ""];
        return { org, title, location, start: e.start, end: e.end, bullets: e.bullets };
      });
  out.experience = roles(entries.experience!).map(({ org, title, location, start, end, bullets }) => ({
    org, title, bullets, ...(location ? { location } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}),
  }));
  out.leadership = roles(entries.leadership!).map(({ org, title, start, end, bullets }) => ({ org, title, bullets, ...(start ? { start } : {}), ...(end ? { end } : {}) }));
  return out;
}

export async function parseResume(file: { data: Buffer; mime: string; filename: string }, llm?: LlmClient, opts: { meter?: CostMeter } = {}): Promise<ResumeParsed> {
  if (file.data.length > LIMITS.resumeMaxBytes) throw new ResumeError(`Resume is over ${Math.round(LIMITS.resumeMaxBytes / 1024 / 1024)} MB.`);
  if (!file.data.length) throw new ResumeError("Resume file is empty.");
  const client = llm ?? getLlm();
  const kind = kindOf(file);
  const base = { task: "resume.parse", tier: "fast" as const, system: RESUME_SYSTEM, cacheSystem: true, schema: ResumeSchema, maxTokens: 4000 };
  let res;
  if (kind === "pdf") {
    res = await client.json({ ...base, prompt: resumePrompt(), documents: [{ mime: PDF, data: file.data.toString("base64") }], input: { kind, filename: file.filename } });
  } else {
    const text = kind === "docx" ? await docxText(file.data) : file.data.toString("utf8");
    if (!text.trim()) throw new ResumeError("Couldn't find any text in the resume.");
    res = await client.json({ ...base, prompt: resumePrompt(text), input: { kind, filename: file.filename, text } });
  }
  opts.meter?.add(res.usage);
  return ResumeSchema.parse(res.data) as ResumeParsed;
}
