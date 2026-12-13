import { describe, expect, it } from 'vitest';
import { chunkText, countWords, normalizeText, sha256Hex } from './text.ts';

const words = (n: number, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

describe('normalizeText', () => {
  it('unifies line endings and collapses blank runs', () => {
    expect(normalizeText('a  \r\nb\r\n\r\n\r\n\r\nc ')).toBe('a\nb\n\nc');
  });
  it('gives the same hash for the same words with different line endings', async () => {
    expect(await sha256Hex(normalizeText('x\r\ny'))).toBe(await sha256Hex(normalizeText('x\ny')));
  });
});

describe('chunkText', () => {
  it('keeps a short text as one chunk', () => {
    const c = chunkText('Hello there.\n\nSecond paragraph.');
    expect(c).toHaveLength(1);
    expect(c[0]!.content).toBe('Hello there.\n\nSecond paragraph.');
  });

  it('groups paragraphs into chunks of about 500 words', () => {
    const text = Array.from({ length: 12 }, (_, i) => words(100, `p${i}w`)).join('\n\n');
    const c = chunkText(text);
    expect(c.length).toBe(3);
    for (const chunk of c) expect(chunk.words).toBeLessThanOrEqual(650);
    expect(c.reduce((s, x) => s + x.words, 0)).toBe(1200);
  });

  it('splits one giant paragraph by words', () => {
    const c = chunkText(words(2000));
    expect(c.length).toBeGreaterThanOrEqual(4);
    expect(c.every((x) => x.words <= 650)).toBe(true);
    expect(c.reduce((s, x) => s + x.words, 0)).toBe(2000);
  });

  it('offsets point at the exact text', () => {
    const text = `${words(400, 'a')}\n\n${words(400, 'b')}`;
    for (const c of chunkText(text)) expect(text.slice(c.charStart, c.charEnd)).toBe(c.content);
  });

  it('labels chunks with pages', () => {
    const p1 = words(300, 'a');
    const p2 = words(300, 'b');
    const text = `${p1}\n\n${p2}`;
    const c = chunkText(text, [
      { label: 'Page 1', start: 0 },
      { label: 'Page 2', start: p1.length + 2 },
    ]);
    expect(c[0]!.location).toBe('Pages 1-2');
  });

  it('returns nothing for empty text', () => {
    expect(chunkText('')).toEqual([]);
    expect(countWords('  ')).toBe(0);
  });
});
