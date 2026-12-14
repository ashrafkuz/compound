/**
 * Dependency-free text extraction, used only as a fallback when @plug/humanizer isn't available
 * (or fails). Handles DOCX (zip + document.xml) and simple PDFs (Flate or plain content streams).
 */
import { inflateRawSync, inflateSync } from "node:zlib";

function readZipEntry(buf: Buffer, name: string): Buffer | null {
  // End of central directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const entryName = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    if (entryName === name) {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function decodeXmlEntities(s: string) {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

export function docxToText(buf: Buffer): string {
  const xml = readZipEntry(buf, "word/document.xml");
  if (!xml) return "";
  const s = xml
    .toString("utf8")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeXmlEntities(s).replace(/\n{3,}/g, "\n\n").trim();
}

function unescapePdfString(s: string) {
  return s.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_, c: string) => {
    if (/^\d+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return ({ n: "\n", r: "", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" } as Record<string, string>)[c] ?? c;
  });
}

function contentToText(content: string): string {
  const out: string[] = [];
  const re = /\((?:\\.|[^\\)])*\)\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ|T\*|ET|-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+T[dD]/g;
  let m: RegExpExecArray | null;
  let line = "";
  const flush = () => { if (line.trim()) out.push(line.trim()); line = ""; };
  while ((m = re.exec(content))) {
    const tok = m[0];
    if (tok.endsWith("Tj")) line += unescapePdfString(tok.slice(tok.indexOf("(") + 1, tok.lastIndexOf(")")));
    else if (tok.endsWith("TJ")) {
      const parts = (m[1] ?? "").match(/\((?:\\.|[^\\)])*\)/g) ?? [];
      line += parts.map((x) => unescapePdfString(x.slice(1, -1))).join("");
    } else if (/T[dD]$/.test(tok)) {
      const nums = tok.trim().split(/\s+/);
      if (Number(nums[1]) !== 0) flush();
    } else flush();
  }
  flush();
  return out.join("\n");
}

export function pdfToText(buf: Buffer): string {
  const raw = buf.toString("latin1");
  const texts: string[] = [];
  const re = /<<([\s\S]*?)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const dict = m[1] ?? "";
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const data = buf.subarray(start, end);
    let content: string | null = null;
    if (/FlateDecode/.test(dict)) {
      try { content = inflateSync(data).toString("latin1"); } catch { content = null; }
    } else if (!/Filter/.test(dict)) content = data.toString("latin1");
    if (content && /T[jJ]/.test(content)) texts.push(contentToText(content));
    re.lastIndex = end;
  }
  return texts.join("\n").trim();
}

export function fileToText(data: Buffer, filename: string, mime: string): string {
  const lower = filename.toLowerCase();
  if (mime === "application/pdf" || lower.endsWith(".pdf")) return pdfToText(data);
  if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) return docxToText(data);
  if (lower.endsWith(".txt") || lower.endsWith(".md") || mime.startsWith("text/")) return data.toString("utf8");
  return "";
}
