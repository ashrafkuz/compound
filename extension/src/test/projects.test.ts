import { describe, expect, it } from 'vitest';
import { briefCardText, parseBriefCard, parseCard } from '../shared/card';
import {
  type Totals,
  barSegments,
  buildDraft,
  canBuildDraft,
  bytesToBase64,
  docIdFromLink,
  formatMinutes,
  headline,
  isSafeLink,
  parseRoute,
  routeHash,
  runAnalysis,
  shownClass,
  stepStates,
  unanalysed,
  uploadType,
} from '../shared/projects';
import { STATE_COPY, panelState, type PanelInput } from '../sidepanel/panelState';

const ID = '00000000-0000-4000-8000-000000000001';
const RID = '00000000-0000-4000-8000-000000000002';
const DOC = '1AbCdEfGhIjKlMnOpQrStUvWxYz0';
const totals = (t: Partial<Totals>): Totals => ({ requirements: 5, analyzed: 5, reuse: 0, adapt: 0, newWork: 0, withPastWork: 0, accepted: 0, pending: 0, rejected: 0, checkFirst: 0, effortAvoidedMinutes: 0, ...t });

describe('projects page routes', () => {
  it('parses and builds every hash route', () => {
    expect(parseRoute('')).toEqual({ name: 'list' });
    expect(parseRoute('#/projects')).toEqual({ name: 'list' });
    expect(parseRoute('#/projects/new')).toEqual({ name: 'new', docId: null });
    expect(parseRoute(`#/projects/new?doc=${DOC}`)).toEqual({ name: 'new', docId: DOC });
    expect(parseRoute('#/projects/new?doc=<script>')).toEqual({ name: 'new', docId: null });
    expect(parseRoute(`#/projects/${ID}`)).toEqual({ name: 'project', id: ID, requirementId: null });
    expect(parseRoute(`#/projects/${ID}/r/${RID}`)).toEqual({ name: 'project', id: ID, requirementId: RID });
    expect(parseRoute(`#/projects/${ID}/compare/${RID}`)).toEqual({ name: 'compare', id: ID, recommendationId: RID });
    expect(parseRoute('#/projects/not-an-id')).toEqual({ name: 'list' });
    expect(parseRoute('#/elsewhere')).toEqual({ name: 'list' });
    for (const hash of ['#/projects', '#/projects/new', `#/projects/new?doc=${DOC}`, `#/projects/${ID}`, `#/projects/${ID}/r/${RID}`, `#/projects/${ID}/compare/${RID}`]) {
      expect(routeHash(parseRoute(hash))).toBe(hash);
    }
  });

  it('accepts only Google Docs links as docs, and only Google links to open', () => {
    expect(docIdFromLink(`https://docs.google.com/document/d/${DOC}/edit`)).toBe(DOC);
    expect(docIdFromLink(`https://docs.google.com/document/u/1/d/${DOC}/edit#heading=x`)).toBe(DOC);
    expect(docIdFromLink(`https://evil.example/document/d/${DOC}`)).toBeNull();
    expect(isSafeLink('https://drive.google.com/file/d/x/view')).toBe(true);
    expect(isSafeLink('javascript:alert(1)')).toBe(false);
    expect(isSafeLink(null)).toBe(false);
  });
});

describe('workspace words and numbers', () => {
  it('writes the headline from the counts', () => {
    expect(headline(totals({ withPastWork: 3 }))).toBe('3 of your 5 requirements already have past work');
    expect(headline(totals({ requirements: 1, analyzed: 1, withPastWork: 1 }))).toBe('1 of your 1 requirement already has past work');
    expect(headline(totals({ withPastWork: 0 }))).toMatch(/none of your 5/);
    expect(headline(totals({ analyzed: 0 }))).toBe('5 requirements, not analysed yet.');
    expect(headline(totals({ requirements: 0, analyzed: 0 }))).toMatch(/add the requirements/);
  });

  it('formats estimates in plain minutes and hours', () => {
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(200)).toBe('3 h 15 min');
    expect(formatMinutes(235)).toBe('4 h');
    expect(formatMinutes(-5)).toBe('0 min');
  });

  it('splits the bar by count, and a rejected recommendation shows as new work', () => {
    expect(barSegments(totals({ reuse: 2, adapt: 1, newWork: 1 })).map((s) => [s.key, s.count, s.share])).toEqual([['reuse', 2, 0.5], ['adapt', 1, 0.25], ['new', 1, 0.25]]);
    expect(barSegments(totals({})).every((s) => s.share === 0)).toBe(true);
    expect(shownClass({ classification: 'adapt', approvalStatus: 'rejected' })).toBe('new');
    expect(shownClass({ classification: 'reuse', approvalStatus: 'accepted' })).toBe('reuse');
    expect(shownClass(undefined)).toBeNull();
  });

  it('marks the five steps', () => {
    expect(stepStates('understanding')).toEqual(['active', 'waiting', 'waiting', 'waiting', 'waiting']);
    expect(stepStates('evaluating')).toEqual(['done', 'done', 'done', 'active', 'waiting']);
    expect(stepStates('done')).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(stepStates('searching', true)).toEqual(['done', 'done', 'yours', 'waiting', 'waiting']);
  });
});

describe('the analysis driver (milestone 13)', () => {
  it('runs analyse, one classify per requirement, then finish, reporting each real step', async () => {
    const calls: string[] = [];
    const call = (async (path: string) => {
      calls.push(path);
      if (path.endsWith('/analyze')) return { toClassify: ['r1', 'r2'] };
      return { project: { id: 'p' } };
    }) as Parameters<typeof runAnalysis>[0];
    const seen: string[] = [];
    await runAnalysis(call, 'p', (p) => seen.push(`${p.stage}:${p.done}/${p.total}`));
    expect(calls).toEqual(['/projects/p/analyze', '/requirements/r1/classify', '/requirements/r2/classify', '/projects/p/finish']);
    expect(seen).toEqual(['searching:0/0', 'evaluating:0/2', 'evaluating:1/2', 'evaluating:2/2', 'preparing:2/2', 'done:2/2']);
  });

  it('classifies at most four requirements at once', async () => {
    let running = 0;
    let peak = 0;
    const call = (async (path: string) => {
      if (path.endsWith('/classify')) {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
      }
      return {};
    }) as Parameters<typeof runAnalysis>[0];
    await runAnalysis(call, 'p', () => undefined, { resume: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] });
    expect(peak).toBe(4);
  });

  it('resumes with only what is left, and stops at the first failure', async () => {
    const calls: string[] = [];
    const call = (async (path: string) => {
      calls.push(path);
      if (path.includes('r2')) throw new Error('budget');
      return {};
    }) as Parameters<typeof runAnalysis>[0];
    await expect(runAnalysis(call, 'p', () => undefined, { resume: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'] })).rejects.toThrow('budget');
    // r1 to r4 start together; once r2 has failed no new request starts and finish never runs.
    expect(calls.slice(0, 4)).toEqual(['/requirements/r1/classify', '/requirements/r2/classify', '/requirements/r3/classify', '/requirements/r4/classify']);
    expect(calls).not.toContain('/requirements/r6/classify');
    expect(calls.some((c) => c.endsWith('/finish'))).toBe(false);
    expect(unanalysed({ requirements: [{ id: 'a' }, { id: 'b' }] as never, recommendations: [{ requirementId: 'a' }] as never })).toEqual(['b']);
  });
});

describe('uploads', () => {
  it('knows the accepted types by MIME type or extension', () => {
    expect(uploadType('brief.pdf', '')).toBe('application/pdf');
    expect(uploadType('brief.DOCX', '')).toMatch(/wordprocessingml/);
    expect(uploadType('notes.md', '')).toBe('text/markdown');
    expect(uploadType('x.bin', 'text/plain')).toBe('text/plain');
    expect(uploadType('photo.png', 'image/png')).toBeNull();
  });
  it('encodes bytes as base64 in chunks', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(atob(bytesToBase64(bytes)).length).toBe(100_000);
    expect(bytesToBase64(new TextEncoder().encode('hi'))).toBe('aGk=');
  });
});

describe('brief card (milestone 11)', () => {
  it('accepts only a doc ID and a title, and never a match-card shape', () => {
    expect(parseBriefCard({ docId: DOC, title: 'spring venture challenge' })).toEqual({ docId: DOC, title: 'spring venture challenge' });
    expect(parseBriefCard({ docId: '../x', title: 't' })).toBeNull();
    expect(parseBriefCard({ docId: DOC })).toBeNull();
    expect(parseCard({ docId: DOC, title: 't' })).toBeNull();
    const t = briefCardText({ docId: DOC, title: `  ${'long '.repeat(40)}` });
    expect(t.title).toBe('start a project from this brief?');
    expect(t.file.length).toBeLessThanOrEqual(80);
    expect(briefCardText({ docId: DOC, title: '' }).file).toBe('this doc');
  });

  it('the doc view explains a brief and an approved part', () => {
    const base: PanelInput = { loaded: true, auth: 'connected', online: true, paused: false, docId: 'doc', result: undefined, matchesLoading: false, loadError: false, latest: undefined };
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'brief' } })).toBe('brief');
    expect(panelState({ ...base, result: { checkedAt: 1, status: 'approved' } })).toBe('approved');
    expect(STATE_COPY.brief).toMatch(/brief/);
  });
});

describe('starting draft', () => {
  const reply = { draft: { docId: 'd', link: 'https://docs.google.com/document/d/d/edit', title: 't' } } as never;

  it('asks for the google permission once, then retries', async () => {
    const calls: string[] = [];
    const granted: string[] = [];
    let first = true;
    const out = await buildDraft(
      async (p) => {
        calls.push(p);
        if (first) {
          first = false;
          throw Object.assign(new Error('needs permission'), { code: 'draft_access', account: 'acct-1' });
        }
        return reply;
      },
      async (a) => { granted.push(a); },
      'proj 1',
    );
    expect(out).toBe(reply);
    expect(calls).toEqual(['/projects/proj%201/draft', '/projects/proj%201/draft']);
    expect(granted).toEqual(['acct-1']);
  });

  it('passes other errors through, and a cancelled permission stops it', async () => {
    await expect(buildDraft(async () => { throw Object.assign(new Error('budget'), { code: 'budget' }); }, async () => undefined, 'p')).rejects.toThrow('budget');
    let calls = 0;
    await expect(
      buildDraft(async () => { calls++; throw Object.assign(new Error('x'), { code: 'draft_access', account: 'a' }); }, async () => { throw new Error('cancelled'); }, 'p'),
    ).rejects.toThrow('cancelled');
    expect(calls).toBe(1);
  });

  it('is offered only after a reuse or adapt suggestion is accepted', () => {
    const view = (recs: object[]) => ({ recommendations: recs }) as never;
    expect(canBuildDraft(view([]))).toBe(false);
    expect(canBuildDraft(view([{ approvalStatus: 'pending', classification: 'adapt', source: {} }]))).toBe(false);
    expect(canBuildDraft(view([{ approvalStatus: 'accepted', classification: 'new', source: null }]))).toBe(false);
    expect(canBuildDraft(view([{ approvalStatus: 'accepted', classification: 'reuse', source: {} }]))).toBe(true);
  });
});
