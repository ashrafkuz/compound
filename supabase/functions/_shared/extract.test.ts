import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { MIME, decodeXml, extractFromBytes, joinSections } from './extract.ts';

async function zip(files: Record<string, string>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return z.generateAsync({ type: 'uint8array' });
}

/** A one-page PDF with the given line of text, with a correct xref table. */
function tinyPdf(line: string): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

describe('extract', () => {
  it('reads Word paragraphs', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Customer interviews</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Seven &amp; counting</w:t></w:r></w:p></w:body></w:document>';
    const { text } = await extractFromBytes(MIME.docx, await zip({ 'word/document.xml': xml }));
    expect(text).toBe('Customer interviews\nSeven & counting');
  });

  it('reads PowerPoint slides in order, with slide labels', async () => {
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    const bytes = await zip({ 'ppt/slides/slide10.xml': slide('Ten'), 'ppt/slides/slide2.xml': slide('Two'), 'ppt/slides/slide1.xml': slide('One') });
    const { text, sections } = await extractFromBytes(MIME.pptx, bytes);
    expect(text).toBe('One\n\nTwo\n\nTen');
    expect(sections.map((s) => s.label)).toEqual(['Slide 1', 'Slide 2', 'Slide 3']);
    expect(text.slice(sections[1]!.start).startsWith('Two')).toBe(true);
  });

  it('reads PDF text with page labels', async () => {
    const { text, sections } = await extractFromBytes(MIME.pdf, tinyPdf('Market sizing method'));
    expect(text).toContain('Market sizing method');
    expect(sections[0]!.label).toBe('Page 1');
  });

  it('reads plain text and Markdown', async () => {
    const { text } = await extractFromBytes(MIME.markdown, new TextEncoder().encode('# Notes\n\nHi'));
    expect(text).toBe('# Notes\n\nHi');
  });

  it('refuses other types', async () => {
    await expect(extractFromBytes('image/png', new Uint8Array())).rejects.toThrow(/Unsupported/);
  });

  it('decodes XML entities', () => {
    expect(decodeXml('a &lt;b&gt; &#233; &#x41;')).toBe('a <b> é A');
  });

  it('skips empty sections', () => {
    expect(joinSections([{ label: 'Page 1', text: ' ' }, { label: 'Page 2', text: 'x' }]).sections).toEqual([{ label: 'Page 2', start: 0 }]);
  });
});
