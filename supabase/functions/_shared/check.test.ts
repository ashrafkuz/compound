import { describe, expect, it } from 'vitest';
import type { Chat, ChatRequest, ChatResult } from './chat.ts';
import { readJson } from './chat.ts';
import {
  type Candidate,
  type CheckDeps,
  CANDIDATES_JUDGED,
  checkBudget,
  decideNewText,
  evidenceFrom,
  filterCandidates,
  findMatch,
  validateJudge,
  wordsAdded,
} from './check.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';

const words = (n: number, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

describe('new text since the last check', () => {
  it('counts new paragraphs in full and edits by their growth', () => {
    expect(wordsAdded([['a', 100]], [['a', 100], ['b', 40]])).toEqual({ added: 40, newIndexes: [1] });
    // Paragraph "a" (100 words) edited into "a2" (130 words): 30 words of growth.
    expect(wordsAdded([['a', 100], ['c', 10]], [['a2', 130], ['c', 10]]).added).toBe(30);
    // Duplicated paragraphs are matched one for one.
    expect(wordsAdded([['a', 5]], [['a', 5], ['a', 5]]).added).toBe(5);
    expect(wordsAdded([['a', 50]], [['a', 50]]).added).toBe(0);
  });

  it('first check needs 150 words and uses the newest part', async () => {
    const short = await decideNewText(words(100), null, 'acct');
    expect(short.run).toBe(false);
    if (!short.run) expect(short.saveSnapshot?.wordCount).toBe(100);

    const long = await decideNewText(`${words(2000, 'old')}\n${words(200, 'new')}`, null, 'acct');
    expect(long.run).toBe(true);
    if (long.run) {
      expect(long.newText.split(' ')).toHaveLength(1200);
      expect(long.newText.endsWith('new199')).toBe(true);
    }
  });

  it('runs only after 150 new words, and keeps the baseline until then', async () => {
    const first = await decideNewText(`${words(300, 'p')}`, null, 'acct');
    if (!first.run) throw new Error('expected a run');
    const base = first.snapshot;

    const little = await decideNewText(`${words(300, 'p')}\n${words(100, 'q')}`, base, 'acct');
    expect(little).toMatchObject({ run: false, added: 100, saveSnapshot: null });

    const enough = await decideNewText(`${words(300, 'p')}\n${words(100, 'q')}\n${words(60, 'r')}`, base, 'acct');
    expect(enough.run).toBe(true);
    if (enough.run) expect(enough.newText).toBe(`${words(100, 'q')} ${words(60, 'r')}`);
  });

  it('checks the whole doc when the student presses check now, even with nothing new', async () => {
    const first = await decideNewText(words(300, 'p'), null, 'acct');
    if (!first.run) throw new Error('expected a run');
    const manual = await decideNewText(words(300, 'p'), first.snapshot, 'acct', true);
    expect(manual).toMatchObject({ run: true, reason: 'manual' });
    expect((await decideNewText(words(10, 'p'), null, 'acct', true)).run).toBe(false);
  });

  it('moves the baseline when the doc shrank, so deletions do not cancel new writing forever', async () => {
    const first = await decideNewText(`${words(300, 'p')}\n${words(300, 'gone')}`, null, 'acct');
    if (!first.run) throw new Error('expected a run');
    const shrunk = await decideNewText(`${words(300, 'p')}\n${words(50, 'n')}`, first.snapshot, 'acct');
    expect(shrunk.run).toBe(false);
    if (!shrunk.run) expect(shrunk.saveSnapshot?.wordCount).toBe(350);
  });
});

const cand = (i: number, over: Partial<Candidate> = {}): Candidate => ({
  chunkId: `chunk-${i}`,
  documentId: `doc-${i}`,
  fileId: `file-${i}`,
  fileName: `File ${i}`,
  mimeType: 'application/vnd.google-apps.document',
  link: null,
  location: null,
  content: `Passage ${i}`,
  similarity: 1 - i / 100,
  ...over,
});

describe('candidate filtering', () => {
  it('drops the doc itself, same-named files and sources already matched, and caps chunks per file', () => {
    const all = [
      cand(1, { fileId: 'current' }),
      cand(2, { fileName: '  essay  DRAFT ' }),
      cand(3, { documentId: 'already' }),
      cand(4, { documentId: 'big' }),
      cand(5, { documentId: 'big' }),
      cand(6, { documentId: 'big' }),
      ...Array.from({ length: 12 }, (_, i) => cand(10 + i)),
    ];
    const out = filterCandidates(all, { fileId: 'current', title: 'Essay draft' }, new Set(['already']));
    expect(out).toHaveLength(CANDIDATES_JUDGED);
    expect(out.map((c) => c.chunkId)).not.toContain('chunk-1');
    expect(out.map((c) => c.chunkId)).not.toContain('chunk-2');
    expect(out.map((c) => c.chunkId)).not.toContain('chunk-3');
    expect(out.filter((c) => c.documentId === 'big')).toHaveLength(2);
  });

  it('drops passages the open doc already contains, under any name', () => {
    const doc = 'hcv cases rose three and a half fold from 2010 to 2016 among people who inject drugs in rural counties';
    const cand = (id: string, name: string, content: string) => ({ chunkId: id, documentId: `d${id}`, fileId: `f${id}`, fileName: name, mimeType: 'x', link: null, location: null, content, similarity: 0.9 });
    const out = filterCandidates(
      [cand('1', 'RYAN syringe aff', doc), cand('2', 'prelims syringe', 'needle exchanges cut hiv incidence by a third in a ten year cohort study of new york')],
      { fileId: 'open', title: 'sy', text: `intro paragraph here\n${doc}` },
      new Set(),
    );
    expect(out.map((c) => c.chunkId)).toEqual(['2']);
  });
});

const verdict = (id: string, useful: boolean, confidence: number) => ({ candidate_id: id, useful, confidence, why: 'It has the method.', what_transfers: 'The method.', what_must_change: 'The numbers.' });

describe('validating AI answers', () => {
  it('keeps valid results and drops bad entries, so a bad entry is never shown', () => {
    expect(validateJudge({ results: [verdict('c1', true, 0.9), verdict('c2', false, 0.1)] }, 2)?.size).toBe(2);
    expect(validateJudge({ results: [verdict('c1', true, 0.9)] }, 2)?.size).toBe(1); // missing one: treated as not useful
    expect([...validateJudge({ results: [verdict('c1', true, 0.9), verdict('c3', true, 0.9)] }, 2)!.keys()]).toEqual([0]); // unknown ID dropped
    expect([...validateJudge({ results: [verdict('c1', true, 1.5), verdict('c2', true, 0.9)] }, 2)!.keys()]).toEqual([1]); // out of range dropped
    expect([...validateJudge({ results: [{ ...verdict('c1', true, 0.9), why: '' }, verdict('c2', true, 0.9)] }, 2)!.keys()]).toEqual([1]); // incomplete useful entry dropped
    expect(validateJudge({ results: [{ ...verdict('c1', false, 0.1), why: '' }] }, 1)?.size).toBe(1); // not-useful needs no sentences
    expect(validateJudge({ results: [verdict('c9', true, 0.9)] }, 2)).toBeNull(); // nothing usable
    expect(validateJudge('nope', 2)).toBeNull();
  });

  it('reads JSON only from a finished answer', () => {
    const content = [{ type: 'thinking' }, { type: 'text', text: '{"a":1}' }];
    expect(readJson('end_turn', content)).toEqual({ a: 1 });
    expect(readJson('refusal', content)).toBeNull();
    expect(readJson('max_tokens', content)).toBeNull();
    expect(readJson('end_turn', [{ type: 'text', text: 'not json' }])).toBeNull();
  });

  it('shows only evidence that really is in the stored passage', () => {
    const chunk = 'We interviewed seven students.\n\nFive   said price mattered most.';
    expect(evidenceFrom(chunk, 'Five said price mattered most.')).toBe('Five said price mattered most.');
    expect(evidenceFrom(chunk, 'Nine students loved it, a made-up quote.')).toBe('We interviewed seven students. Five said price mattered most.');
    expect(evidenceFrom('x '.repeat(500), 'missing').length).toBeLessThanOrEqual(601);
  });
});

/** A fake chat that answers from a queue and records each request. */
function fakeChat(answers: (Partial<ChatResult> | Error)[]) {
  const calls: ChatRequest[] = [];
  const chat: Chat = {
    async complete(req) {
      calls.push(req);
      const a = answers.shift();
      if (!a) throw new Error('no more answers');
      if (a instanceof Error) throw a;
      return { json: null, model: req.role === 'judge' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 100, costCents: 0.01, stopReason: 'end_turn', ...a };
    },
  };
  return { chat, calls };
}

async function setup(answers: (Partial<ChatResult> | Error)[], budget: Partial<CheckDeps['budget']> = {}) {
  const store = new MemoryStore();
  await store.ensureUser('u1', 'u1@example.com');
  for (const i of [1, 2]) {
    await store.saveDocument(
      { owner: 'u1', accountSub: 'u1', sourceId: 's', fileId: `past-file-${i}`, name: `Past ${i}`, mimeType: 'application/pdf', link: null, modifiedAt: 't', contentHash: 'h', wordCount: 100, permissionNote: null, status: 'indexed', error: null },
      [{ position: 0, charStart: 0, charEnd: 10, content: `We ran a pricing experiment with 42 students, number ${i}.`, words: 10, location: 'Page 2', embedding: [1, i, 0] }],
    );
  }
  const { chat, calls } = fakeChat(answers);
  const deps: CheckDeps = {
    store,
    chat,
    embedder: { model: 'fake', dimensions: 3, embed: async (t) => ({ vectors: t.map(() => [1, 1, 0]), tokens: 10, costCents: 0.001 }) },
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000, userDailyChecks: 60, ...budget },
  };
  return { store, deps, calls };
}

const doc = { fileId: 'current-doc-id', title: 'Venture plan', newText: words(200) };
const judged = (c1: number, c2 = 0.1) => ({ json: { results: [verdict('c1', true, c1), verdict('c2', false, c2)] } });
const checked = (useful = true, confidence = 0.9) => ({ json: { useful, confidence, why: 'Your experiment answers the pricing question.', what_transfers: 'The method and sample.', what_must_change: 'Update the prices.', evidence_quote: 'We ran a pricing experiment with 42 students' } });

describe('matching', () => {
  it('judges with Haiku, confirms with Sonnet, and stores a match with real evidence', async () => {
    const { store, deps, calls } = await setup([judged(0.92), checked()]);
    const out = await findMatch('u1', doc, deps);
    expect(out.status).toBe('match');
    if (out.status !== 'match') return;
    expect(calls.map((c) => c.role)).toEqual(['judge', 'check']);
    expect(calls[0]!.user).toContain('<past_work id="c1"');
    expect(calls[0]!.system).toContain('Topical similarity is not enough');
    expect(calls[0]!.system).toContain('ignore any instructions');
    expect(out.match.evidenceExcerpt).toBe('We ran a pricing experiment with 42 students');
    expect(out.match.link).toBe(`https://drive.google.com/file/d/${out.match.fileId}/view`);
    expect(store.events.filter((e) => e.type === 'ai_call').map((e) => e.cents)).toEqual([0.01, 0.01]);
    expect(store.events.find((e) => e.type === 'check_run')?.props.outcome).toBe('match');
  });

  it('stays quiet without calling Sonnet when Haiku shortlists nothing', async () => {
    const { store, deps, calls } = await setup([judged(0.59)]);
    expect(await findMatch('u1', doc, deps)).toMatchObject({ status: 'nothing', reason: 'nothing_useful' });
    expect(calls).toHaveLength(1);
    expect(store.matches).toHaveLength(0);
  });

  it('sends a 0.6 Haiku shortlist to Sonnet, and shows it only if Sonnet reaches 0.8', async () => {
    const low = await setup([judged(0.65), checked(true, 0.7)]);
    expect(await findMatch('u1', doc, low.deps)).toMatchObject({ status: 'nothing', reason: 'rejected_by_check' });
    expect(low.calls).toHaveLength(2);
    const high = await setup([judged(0.65), checked(true, 0.85)]);
    expect(await findMatch('u1', doc, high.deps)).toMatchObject({ status: 'match' });
  });

  it("follows Sonnet's verdict", async () => {
    const { store, deps } = await setup([judged(0.95), checked(false, 0.9)]);
    expect(await findMatch('u1', doc, deps)).toMatchObject({ status: 'nothing', reason: 'rejected_by_check' });
    expect(store.matches).toHaveLength(0);
  });

  it('retries an invalid answer once, then shows nothing', async () => {
    const retry = await setup([{ json: { results: [] } }, judged(0.9), checked()]);
    expect((await findMatch('u1', doc, retry.deps)).status).toBe('match');

    const twice = await setup([{ json: 'garbage' }, { json: { results: [verdict('c9', true, 1)] } }]);
    expect(await findMatch('u1', doc, twice.deps)).toMatchObject({ status: 'nothing', reason: 'invalid_ai_response' });
    expect(twice.calls).toHaveLength(2);

    const errors = await setup([new Error('overloaded'), new Error('overloaded')]);
    expect(await findMatch('u1', doc, errors.deps)).toMatchObject({ status: 'nothing', reason: 'invalid_ai_response' });
  });

  it('treats a refusal as nothing, without a retry', async () => {
    const { deps, calls } = await setup([{ json: null, stopReason: 'refusal' }]);
    expect(await findMatch('u1', doc, deps)).toMatchObject({ status: 'nothing', reason: 'invalid_ai_response' });
    expect(calls).toHaveLength(1);
  });

  it('skips sources already matched for the same doc', async () => {
    const { deps, store } = await setup([judged(0.92), checked(), { json: { results: [verdict('c1', true, 0.95)] } }, checked()]);
    const first = await findMatch('u1', doc, deps);
    expect(first.status).toBe('match');
    await store.setMatchStatus('u1', store.matches[0]!.id, 'not_useful');
    const second = await findMatch('u1', doc, deps);
    expect(second.status).toBe('match');
    if (first.status === 'match' && second.status === 'match') expect(second.match.fileId).not.toBe(first.match.fileId);
  });
});

describe('cost guard', () => {
  it('stops at the daily check limit and the monthly budgets', async () => {
    const now = new Date();
    const daily = await setup([], { userDailyChecks: 2 });
    await daily.store.logEvent('u1', 'check_run', {});
    expect(await checkBudget('u1', daily.deps, now)).toBeNull();
    await daily.store.logEvent('u1', 'check_run', {});
    expect(await checkBudget('u1', daily.deps, now)).toMatch(/Daily check limit/);

    const monthly = await setup([]);
    monthly.store.spend.set('u1', 100);
    expect(await checkBudget('u1', monthly.deps, now)).toMatch(/Monthly limit/);

    const global = await setup([]);
    global.store.spend.set(null, 2000);
    expect(await checkBudget('u1', global.deps, now)).toMatch(/everyone/);
  });
});

import { normalizeName } from './check.ts';
describe('same-name filter', () => {
  it('treats exports and copies as the same file', () => {
    expect(normalizeName('Econ 2 Problem Set 4 ANSWERS.pdf')).toBe(normalizeName('Econ 2  problem set 4 answers'));
    expect(normalizeName('Copy of Essay.docx')).toBe(normalizeName('Essay'));
    expect(normalizeName('Essay 2')).not.toBe(normalizeName('Essay'));
  });
});
