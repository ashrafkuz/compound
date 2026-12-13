import { describe, expect, it } from 'vitest';
import { DEFAULT_SITE_SETTINGS, MAX_PAGE_CHARS, builtInSite, cleanPageText, isPageKey, isWordEditorFrame, normalizePageUrl, originOf, pageAddress, pageKey, siteFor } from '../shared/sites';

const DOC = '1EsmgyJf4nq951em81VZRKBcEOK-LBzZ-3fLqQX4xcVA';

describe('which sites Compound reads', () => {
  it('reads Google Docs and Slides through Drive, by file ID', () => {
    expect(builtInSite(`https://docs.google.com/document/d/${DOC}/edit`)).toEqual({ kind: 'doc', site: 'docs', fileId: DOC });
    expect(builtInSite(`https://docs.google.com/presentation/u/1/d/${DOC}/edit#slide=id.p`)).toEqual({ kind: 'doc', site: 'slides', fileId: DOC });
    expect(builtInSite('https://docs.google.com/spreadsheets/d/abc/edit')).toBeNull();
  });

  it('knows Canvas, and treats assignments, discussions and quizzes as possible briefs', () => {
    expect(builtInSite('https://bcourses.berkeley.edu/courses/123/assignments/456')).toEqual({ kind: 'page', site: 'canvas', briefHint: true });
    expect(builtInSite('https://school.instructure.com/courses/1/pages/week-3')).toEqual({ kind: 'page', site: 'canvas', briefHint: false });
    expect(builtInSite('https://instructure.com.evil.example/courses/1/assignments/2')).toBeNull();
  });

  it('knows Word on the web, Notion and Overleaf, and nothing over plain http', () => {
    expect(builtInSite('https://word.cloud.microsoft/edit?docid=1')?.site).toBe('word');
    expect(builtInSite('https://contoso.sharepoint.com/:w:/r/sites/x/Doc.docx')?.site).toBe('word');
    expect(builtInSite('https://contoso.sharepoint.com/sites/team/Shared%20Documents')).toBeNull();
    expect(builtInSite('https://www.notion.so/Essay-plan-0123')?.site).toBe('notion');
    expect(builtInSite('https://www.overleaf.com/project/64f0')?.site).toBe('overleaf');
    expect(builtInSite('https://www.overleaf.com/learn')).toBeNull();
    expect(builtInSite('http://school.instructure.com/courses/1')).toBeNull();
    expect(isWordEditorFrame('https://usc-word-edit.officeapps.live.com/we/wordeditorframe.aspx')).toBe(true);
    expect(isWordEditorFrame('https://officeapps.live.com.evil.example/')).toBe(false);
  });

  it('honours the toggles and the sites the student added', () => {
    const canvas = 'https://school.instructure.com/courses/1/pages/x';
    expect(siteFor(canvas, { disabled: ['canvas'], custom: [] })).toBeNull();
    expect(siteFor(canvas, DEFAULT_SITE_SETTINGS)?.kind).toBe('page');
    expect(siteFor('https://canvas.school.edu/courses/9/assignments/3', { disabled: [], custom: ['https://canvas.school.edu'] })).toEqual({ kind: 'page', site: 'custom', briefHint: true });
    expect(siteFor('https://other.example/', { disabled: [], custom: ['https://canvas.school.edu'] })).toBeNull();
    expect(originOf('https://Canvas.School.edu/x?y')).toBe('https://canvas.school.edu');
    expect(originOf('http://x.example/')).toBeNull();
  });
});

describe('page keys', () => {
  it('names one page the same way however it was opened', async () => {
    const a = await pageKey('https://School.instructure.com/courses/1/assignments/2/?module_item_id=9#submit');
    const b = await pageKey('https://school.instructure.com/courses/1/assignments/2');
    expect(a).toBe(b);
    expect(isPageKey(a)).toBe(true);
    expect(await pageKey('https://school.instructure.com/courses/1/assignments/3')).not.toBe(a);
    expect(await pageKey('http://school.instructure.com/x')).toBeNull();
  });

  it('keeps the query parameters that name a Word document, and drops the rest', () => {
    expect(normalizePageUrl('https://onedrive.live.com/edit.aspx?resid=ABC!1&wdOrigin=x&cid=7')).toBe('https://onedrive.live.com/edit.aspx?cid=7&resid=ABC!1');
    expect(pageAddress('https://onedrive.live.com/edit.aspx?resid=ABC!1&token=secret')).toBe('https://onedrive.live.com/edit.aspx');
  });
});

describe('page text', () => {
  it('tidies spacing, keeps paragraph breaks, and caps the size', () => {
    expect(cleanPageText('  Title \n\n\n\n  First   line\u00a0here \n second\t\tline \n\n')).toBe('Title\n\nFirst line here\nsecond line');
    expect(cleanPageText('x'.repeat(MAX_PAGE_CHARS + 50))).toHaveLength(MAX_PAGE_CHARS);
  });
});
