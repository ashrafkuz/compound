// Text normalisation, hashing and chunking. Pure functions, shared by the api function and tests.

/** A labelled region of the text, such as "Page 3" or "Slide 2", starting at a character offset. */
export interface Section {
  label: string;
  start: number;
}

export interface Chunk {
  position: number;
  charStart: number;
  charEnd: number;
  content: string;
  words: number;
  /** "Page 3", "Slides 2-3", or null when the format has no pages. */
  location: string | null;
}

/** Normalise line endings and whitespace so the hash only changes when the words change. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function countWords(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface Span {
  start: number;
  end: number;
  words: number;
}

/** Paragraph spans (runs of text separated by blank lines), with long paragraphs split by words. */
function spans(text: string, maxWords: number): Span[] {
  const out: Span[] = [];
  const para = /\S[\s\S]*?(?=\n\s*\n|$)/g;
  for (const m of text.matchAll(para)) {
    const start = m.index ?? 0;
    const body = m[0];
    const words = [...body.matchAll(/\S+/g)];
    if (words.length <= maxWords) {
      out.push({ start, end: start + body.length, words: words.length });
      continue;
    }
    for (let i = 0; i < words.length; i += maxWords) {
      const first = words[i]!;
      const last = words[Math.min(i + maxWords, words.length) - 1]!;
      out.push({
        start: start + (first.index ?? 0),
        end: start + (last.index ?? 0) + last[0].length,
        words: Math.min(maxWords, words.length - i),
      });
    }
  }
  return out;
}

function locate(sections: Section[], start: number, end: number): string | null {
  if (!sections.length) return null;
  const at = (offset: number) => {
    let found: Section | null = null;
    for (const s of sections) if (s.start <= offset) found = s;
    return found;
  };
  const a = at(start);
  const b = at(Math.max(start, end - 1));
  if (!a) return b?.label ?? null;
  if (!b || a === b) return a.label;
  // "Page 3" + "Page 4" -> "Pages 3-4"
  const [kindA, numA] = a.label.split(' ');
  const [kindB, numB] = b.label.split(' ');
  if (kindA === kindB && numA && numB) return `${kindA}s ${numA}-${numB}`;
  return `${a.label} to ${b.label}`;
}

/**
 * Split text into chunks of about `targetWords` words on paragraph boundaries.
 * Character offsets point into `text`, so evidence can be quoted from the exact place.
 */
export function chunkText(text: string, sections: Section[] = [], targetWords = 500, maxWords = 650): Chunk[] {
  const chunks: Chunk[] = [];
  let group: Span[] = [];
  let words = 0;

  const flush = () => {
    if (!group.length) return;
    const charStart = group[0]!.start;
    const charEnd = group[group.length - 1]!.end;
    chunks.push({
      position: chunks.length,
      charStart,
      charEnd,
      content: text.slice(charStart, charEnd),
      words,
      location: locate(sections, charStart, charEnd),
    });
    group = [];
    words = 0;
  };

  for (const span of spans(text, maxWords)) {
    if (words > 0 && words + span.words > maxWords) flush();
    group.push(span);
    words += span.words;
    if (words >= targetWords) flush();
  }
  flush();
  return chunks;
}
