// Turns file bytes into plain text, with page or slide boundaries where the format has them.
import JSZip from 'jszip';
import { extractText, getDocumentProxy } from 'unpdf';
import { type Section, normalizeText } from './text.ts';

export const MIME = {
  gdoc: 'application/vnd.google-apps.document',
  gslides: 'application/vnd.google-apps.presentation',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  text: 'text/plain',
  markdown: 'text/markdown',
  markdownAlt: 'text/x-markdown',
} as const;

export const INDEXABLE_MIME_TYPES: readonly string[] = Object.values(MIME);
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface Extracted {
  text: string;
  sections: Section[];
}

export class UnsupportedFileError extends Error {}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text of one OOXML part: keeps text runs, turns paragraph ends into newlines, drops everything else. */
function ooxmlText(xml: string, textTag: 'w:t' | 'a:t', paraTag: 'w:p' | 'a:p'): string {
  const marked = xml
    .replace(new RegExp(`</${paraTag}>`, 'g'), '\u0001')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<(w|a):br\/>/g, '\n');
  const parts: string[] = [];
  const re = new RegExp(`<${textTag}(?:\\s[^>]*)?>([^<]*)</${textTag}>|\\u0001`, 'g');
  for (const m of marked.matchAll(re)) parts.push(m[1] !== undefined ? decodeXml(m[1]) : '\n');
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export async function docxToText(bytes: Uint8Array): Promise<Extracted> {
  const zip = await JSZip.loadAsync(bytes);
  const doc = zip.file('word/document.xml');
  if (!doc) throw new UnsupportedFileError('Not a Word document.');
  return { text: ooxmlText(await doc.async('string'), 'w:t', 'w:p'), sections: [] };
}

export async function pptxToText(bytes: Uint8Array): Promise<Extracted> {
  const zip = await JSZip.loadAsync(bytes);
  const slides = Object.keys(zip.files)
    .map((name) => ({ name, n: Number(name.match(/^ppt\/slides\/slide(\d+)\.xml$/)?.[1]) }))
    .filter((s) => Number.isFinite(s.n))
    .sort((a, b) => a.n - b.n);
  if (!slides.length) throw new UnsupportedFileError('No slides found.');
  return joinSections(
    await Promise.all(
      slides.map(async (s, i) => ({ label: `Slide ${i + 1}`, text: ooxmlText(await zip.file(s.name)!.async('string'), 'a:t', 'a:p') })),
    ),
  );
}

export async function pdfToText(bytes: Uint8Array): Promise<Extracted> {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  return joinSections(pages.map((t, i) => ({ label: `Page ${i + 1}`, text: t })));
}

/** Join labelled pieces with blank lines and record where each starts. Empty pieces are skipped. */
export function joinSections(pieces: { label: string; text: string }[]): Extracted {
  let text = '';
  const sections: Section[] = [];
  for (const p of pieces) {
    // Normalised per piece so that normalising the joined text again changes nothing and offsets hold.
    const body = normalizeText(p.text);
    if (!body) continue;
    if (text) text += '\n\n';
    sections.push({ label: p.label, start: text.length });
    text += body;
  }
  return { text, sections };
}

export async function extractFromBytes(mimeType: string, bytes: Uint8Array): Promise<Extracted> {
  switch (mimeType) {
    case MIME.docx:
      return docxToText(bytes);
    case MIME.pptx:
      return pptxToText(bytes);
    case MIME.pdf:
      return pdfToText(bytes);
    case MIME.text:
    case MIME.markdown:
    case MIME.markdownAlt:
      return { text: new TextDecoder('utf-8', { fatal: false }).decode(bytes), sections: [] };
    default:
      throw new UnsupportedFileError(`Unsupported type ${mimeType}.`);
  }
}
