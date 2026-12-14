import { describe, expect, it } from 'vitest';
import type { ChatRequest } from './chat.ts';
import { encryptSecret, hashToken, importTokenKey } from './crypto.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';
import { AccessTokens } from './oauth.ts';
import {
  type FeedbackEntry,
  type RecommendationView,
  type Verification,
  applyDecision,
  buildRecommendation,
  findInsight,
  freshness,
  gate,
  nearestRequirement,
  netEffort,
  projectTotals,
  requirementCandidates,
  validateClassify,
  validateDetection,
  validateExtraction,
  validateVerify,
} from './projects.ts';
import { type Context, handle } from './router.ts';
import { DRIVE_FILE, DRIVE_READONLY } from './google.ts';

// ---------------------------------------------------------------------------------------------
// Fixtures

const KEY_B64 = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const words = (n: number, w = 'w') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

const BRIEF = `Spring Venture Challenge. Teams must submit a business plan by March 1. The plan must include a market sizing for the first year. You must describe the customer problem with evidence from real customers. Judges score the business model and the competitive analysis.`;

const EXTRACTION = {
  title: 'spring venture challenge',
  summary: 'A business plan for a student venture competition.',
  objective: 'Win funding for a campus venture.',
  project_type: 'business plan',
  deliverables: ['business plan'],
  dependencies: [],
  evaluation_criteria: ['business model', 'competitive analysis'],
  learning_objectives: [],
  constraints: [],
  deadlines: ['March 1'],
  evidence_needed: ['evidence from real customers'],
  requirements: [
    { title: 'customer problem', detail: 'Describe the problem with evidence.', origin: 'explicit', quote: 'You must describe the customer problem with evidence from real customers.' },
    { title: 'market sizing', detail: 'Size the first-year market.', origin: 'explicit', quote: 'The plan must include a market sizing for the first year.' },
    { title: 'competitive analysis', detail: 'Compare competitors.', origin: 'explicit', quote: 'this sentence is not in the brief at all' },
  ],
};

const CHECKS_YES = Object.fromEntries(
  ['addresses_requirement', 'comparable_context', 'method_transfers', 'evidence_valid', 'reuse_allowed', 'net_effort_saved'].map((n) => [n, { result: 'yes', note: 'fine.' }]),
);

const VERIFY = {
  useful: true,
  classification: 'adapt',
  confidence: 0.9,
  check_first: false,
  title: 'customer interviews',
  what_done: 'You interviewed seven students about meal plans.',
  why: 'The interviews show the problem first-hand.',
  transfers: ['the interview quotes'],
  does_not_transfer: ['the old pricing'],
  adaptations: ['re-check the target group'],
  remaining_actions: ['pick the three strongest quotes', 'write the problem statement'],
  limitations: 'only seven interviews.',
  learning_risk: 'low',
  checks: CHECKS_YES,
  transfer_map: [{ past: 'seven interviews', current: 'evidence of the problem', status: 'transfers_directly' }],
  effort_minutes: { baseline: 240, retrieval: 10, adaptation: 30, verification: 20 },
  evidence_quote: 'We interviewed seven students about late-night meals.',
};

function verification(over: Partial<Verification> = {}): Verification {
  return { ...validateVerify(VERIFY)!, ...over };
}

/** A chat that answers each role from a queue (or a fixed answer), and records what it was asked. */
function scriptedChat(script: Partial<Record<ChatRequest['role'], unknown[]>>) {
  const asked: ChatRequest[] = [];
  return {
    asked,
    chat: {
      complete: async (r: ChatRequest) => {
        asked.push(r);
        const queue = script[r.role];
        const json = queue && queue.length ? (queue.length > 1 ? queue.shift() : queue[0]) : null;
        return { json, model: r.role, inputTokens: 100, outputTokens: 50, costCents: 0.05, stopReason: 'end_turn' };
      },
    },
  };
}

/** A fake Google that serves one doc to the account 'me'. */
function fakeGoogle(docs: Record<string, { name: string; text: string }>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'at-me', expires_in: 3600 });
    const m = url.match(/\/drive\/v3\/files\/([\w-]+)(\/export)?\?/);
    if (m && docs[m[1]!]) {
      if (new Headers(init?.headers).get('Authorization') !== 'Bearer at-me') return new Response('no', { status: 404 });
      if (m[2]) return new Response(docs[m[1]!]!.text);
      return Response.json({ id: m[1], name: docs[m[1]!]!.name, mimeType: 'application/vnd.google-apps.document', modifiedTime: 't' });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

async function setup(script: Partial<Record<ChatRequest['role'], unknown[]>> = {}, docs: Record<string, { name: string; text: string }> = {}) {
  const store = new MemoryStore();
  const tokenKey = await importTokenKey(KEY_B64);
  const f = fakeGoogle(docs);
  const { chat, asked } = scriptedChat(script);
  const oauth = { clientId: 'c', clientSecret: 's', extensionId: 'e' };
  const c: Context = {
    store,
    embedder: { model: 'fake', dimensions: 3, embed: async (t) => ({ vectors: t.map(() => [1, 2, 3]), tokens: 0, costCents: 0.001 }) },
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000, userDailyChecks: 60, userDailyProjects: 10 },
    chat,
    oauth,
    tokenKey,
    tokens: new AccessTokens(oauth, store, tokenKey, f),
    fetch: f,
  };
  const session = 'session-me';
  await store.ensureUser('me', 'me@example.com');
  await store.createSession('me', await hashToken(session));
  await store.saveAccount({ sub: 'me', owner: 'me', email: 'me@example.com', refreshTokenEnc: await encryptSecret(tokenKey, 'rt-me'), scopes: 's', needsReconnect: false });
  // A past file: interviews that match every requirement (the fake embedder makes everything close).
  await store.saveDocument(
    { owner: 'me', accountSub: 'me', sourceId: 's', fileId: 'past-interviews', name: 'meal plan interviews', mimeType: 'application/vnd.google-apps.document', link: null, modifiedAt: '2026-02-01T00:00:00Z', contentHash: 'h', wordCount: 100, permissionNote: null, status: 'indexed', error: null },
    [{ position: 0, charStart: 0, charEnd: 1, content: 'We interviewed seven students about late-night meals. Most skipped dinner on study nights.', words: 12, location: 'Page 2', embedding: [1, 2, 3] }],
  );
  const call = async (method: string, path: string, body?: unknown, s: string | null = session) => {
    const res = await handle(
      new Request(`https://x.supabase.co/functions/v1/api${path}`, {
        method,
        headers: { ...(s ? { Authorization: `Bearer ${s}` } : {}), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      c,
    );
    return { status: res.status, body: (await res.json()) as any };
  };
  return { store, c, call, asked };
}

const FULL_SCRIPT: Partial<Record<ChatRequest['role'], unknown[]>> = {
  extract: [EXTRACTION],
  classify: [{ best_candidate: 'c1', classification: 'adapt', confidence: 0.8, reason: 'The interviews fit.', new_work_steps: ['list competitors'] }],
  verify: [VERIFY],
};

/** Runs the whole sequence the page drives: create, extract, analyze, classify each, finish. */
async function analysed(script: Partial<Record<ChatRequest['role'], unknown[]>> = FULL_SCRIPT) {
  const t = await setup(script);
  const created = await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF }, deadline: '2027-03-01' });
  expect(created.status).toBe(200);
  const id = created.body.project.id as string;
  const extracted = await t.call('POST', `/projects/${id}/extract`);
  expect(extracted.status).toBe(200);
  const started = await t.call('POST', `/projects/${id}/analyze`);
  expect(started.status).toBe(200);
  for (const rid of started.body.toClassify as string[]) expect((await t.call('POST', `/requirements/${rid}/classify`)).status).toBe(200);
  const finished = await t.call('POST', `/projects/${id}/finish`);
  return { ...t, id, view: finished.body };
}

// ---------------------------------------------------------------------------------------------
// Validation of AI output

describe('requirement extraction (milestone 12)', () => {
  it('keeps explicit requirements only when their quote is really in the brief', () => {
    const x = validateExtraction(EXTRACTION, BRIEF)!;
    expect(x.requirements.map((r) => [r.title, r.origin])).toEqual([
      ['customer problem', 'explicit'],
      ['market sizing', 'explicit'],
      ['competitive analysis', 'inferred'], // the quote was made up, so it is not claimed as stated
    ]);
    expect(x.requirements[2]!.quote).toBeNull();
    expect(x.details.deadlines).toEqual(['March 1']);
  });

  it('drops bad entries and duplicates, caps the list, and fails only when nothing is left', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ title: `r${i}`, detail: '', origin: 'inferred', quote: '' }));
    expect(validateExtraction({ ...EXTRACTION, requirements: many }, BRIEF)!.requirements).toHaveLength(15);
    const messy = [{ title: '', detail: 'x', origin: 'explicit', quote: '' }, null, { title: 'A', detail: '', origin: 'weird', quote: '' }, { title: 'a', detail: '', origin: 'inferred', quote: '' }];
    expect(validateExtraction({ ...EXTRACTION, requirements: messy }, BRIEF)!.requirements).toEqual([{ title: 'A', detail: '', origin: 'inferred', quote: null }]);
    expect(validateExtraction({ ...EXTRACTION, requirements: [{ title: '' }] }, BRIEF)).toBeNull();
    expect(validateExtraction({ title: 'x' }, BRIEF)).toBeNull();
    expect(validateExtraction(null, BRIEF)).toBeNull();
  });

  it('validates brief detection', () => {
    expect(validateDetection({ is_brief: true, confidence: 0.9, title: 'Venture challenge' })).toEqual({ isBrief: true, confidence: 0.9, title: 'Venture challenge' });
    expect(validateDetection({ is_brief: 'yes', confidence: 0.9, title: '' })).toBeNull();
    expect(validateDetection({ is_brief: true, confidence: 2, title: '' })).toBeNull();
  });
});

describe('classification gating (milestone 14)', () => {
  it('never lets a proposal point at a passage that does not exist', () => {
    expect(validateClassify({ best_candidate: 'c9', classification: 'reuse', confidence: 0.9, reason: 'r', new_work_steps: ['s'] }, 3)).toMatchObject({ best: -1, classification: 'new' });
    expect(validateClassify({ best_candidate: 'c2', classification: 'new', confidence: 0.9, reason: 'r', new_work_steps: ['s'] }, 3)).toMatchObject({ best: -1, classification: 'new', confidence: 0 });
    expect(validateClassify({ best_candidate: 'c2', classification: 'adapt', confidence: 0.7, reason: 'r', new_work_steps: ['s'] }, 3)).toMatchObject({ best: 1, classification: 'adapt' });
    expect(validateClassify({ best_candidate: 'c2', classification: 'adapt', confidence: 0.7, reason: 'r', new_work_steps: [] }, 3)).toBeNull();
    expect(validateClassify({ best_candidate: 'c1', classification: 'maybe', confidence: 0.7, reason: 'r', new_work_steps: ['s'] }, 3)).toBeNull();
  });

  it('shows Reuse or Adapt only when the verification passes every gate', () => {
    expect(gate(verification())).toEqual({ classification: 'adapt', reason: 'shown' });
    expect(gate(verification({ classification: 'reuse' }))).toEqual({ classification: 'reuse', reason: 'shown' });
    expect(gate(null).classification).toBe('new');
    expect(gate(verification({ useful: false })).reason).toBe('not_useful');
    expect(gate(verification({ confidence: 0.55 })).reason).toBe('low_confidence');
    expect(gate(verification({ confidence: 0.6 })).reason).toBe('shown');
    const no = (name: string) => verification({ checks: { ...verification().checks, [name]: { result: 'no', note: 'n' } } });
    expect(gate(no('addresses_requirement')).reason).toBe('does_not_address');
    expect(gate(no('reuse_allowed')).reason).toBe('reuse_not_allowed');
    expect(gate(no('net_effort_saved')).reason).toBe('no_net_effort');
    expect(gate(verification({ effort: netEffort({ baseline: 30, retrieval: 10, adaptation: 20, verification: 10 }) })).reason).toBe('no_net_effort');
  });

  it('requires a complete verification for a useful answer, and clamps effort estimates', () => {
    expect(validateVerify({ ...VERIFY, remaining_actions: [] })).toBeNull();
    expect(validateVerify({ ...VERIFY, checks: { ...CHECKS_YES, evidence_valid: { result: 'maybe', note: '' } } })).toBeNull();
    expect(validateVerify({ ...VERIFY, useful: false, remaining_actions: [], transfer_map: [] })).not.toBeNull();
    expect(validateVerify({ ...VERIFY, effort_minutes: { baseline: 1e9, retrieval: -5, adaptation: 'x', verification: 0 } })!.effort).toEqual({ baseline: 2400, retrieval: 0, adaptation: 0, verification: 0, net: 2400 });
  });

  it('flags check first, uses only real evidence, and builds New work with no source', () => {
    const requirement = { id: 'r1', projectId: 'p', position: 0, title: 'customer problem', detail: '', origin: 'explicit' as const, quote: null, embedding: null };
    const candidate = { chunkId: 'c', documentId: 'd', fileId: 'f', fileName: 'interviews', mimeType: 'x', link: null, location: 'Page 2', content: 'We interviewed seven students about late-night meals.', similarity: 0.8 };
    const proposal = { best: 0, classification: 'adapt' as const, confidence: 0.8, reason: 'r', steps: ['s1'] };
    const now = new Date('2027-01-01T00:00:00Z');
    const shown = buildRecommendation({ owner: 'o', projectId: 'p', requirement, proposal, candidate, verification: verification({ evidenceQuote: 'invented words' }), meta: { id: 'd', modifiedAt: '2022-01-01T00:00:00Z', permissionNote: null }, now });
    expect(shown.record.classification).toBe('adapt');
    expect(shown.record.evidenceExcerpt).toBe('We interviewed seven students about late-night meals.'); // the chunk, not the invented quote
    expect(shown.record.freshnessStatus).toBe('dated');
    expect(shown.record.checkFirst).toBe(true);
    expect(shown.record.approvalStatus).toBe('pending');

    const fresh = buildRecommendation({ owner: 'o', projectId: 'p', requirement, proposal, candidate, verification: verification(), meta: { id: 'd', modifiedAt: '2026-06-01T00:00:00Z', permissionNote: null }, now });
    expect(fresh.record.checkFirst).toBe(false);
    const shared = buildRecommendation({ owner: 'o', projectId: 'p', requirement, proposal, candidate, verification: verification(), meta: { id: 'd', modifiedAt: '2026-06-01T00:00:00Z', permissionNote: 'Shared with you by a classmate.' }, now });
    expect(shared.record).toMatchObject({ checkFirst: true, permissionStatus: 'check' });

    const rejected = buildRecommendation({ owner: 'o', projectId: 'p', requirement, proposal, candidate, verification: verification({ useful: false }), meta: null, now });
    expect(rejected.record).toMatchObject({ classification: 'new', documentId: null, chunkId: null, evidenceExcerpt: null, effort: { net: 0 } });
    expect(rejected.record.remainingActions.map((a) => a.text)).toEqual(['s1']);
  });

  it('leaves out the brief, working docs, copies and files to avoid, at most two chunks a file', () => {
    const c = (id: string, file: string, name: string, s: number) => ({ chunkId: id, documentId: `d-${file}`, fileId: file, fileName: name, mimeType: 'x', link: null, location: null, content: 'x', similarity: s });
    const out = requirementCandidates(
      [c('1', 'brief', 'Brief', 0.99), c('2', 'a', 'A', 0.9), c('3', 'a', 'A', 0.89), c('4', 'a', 'A', 0.88), c('5', 'copy', 'Copy of Brief.pdf', 0.87), c('6', 'bad', 'B', 0.86), c('7', 'ok', 'C', 0.5)],
      { fileIds: new Set(['brief']), names: ['Brief'], documentIds: new Set(['d-bad']) },
    );
    expect(out.map((x) => x.chunkId)).toEqual(['2', '3', '7']);
  });

  it('treats copies of one file as one file, so duplicates do not fill every slot', () => {
    const c = (id: string, file: string, name: string, s: number) => ({ chunkId: id, documentId: `d-${file}`, fileId: file, fileName: name, mimeType: 'x', link: null, location: null, content: 'x', similarity: s });
    const out = requirementCandidates(
      [c('1', 'a', 'syringe aff', 0.9), c('2', 'b', 'Copy of syringe aff', 0.89), c('3', 'c', 'syringe aff', 0.88), c('4', 'd', 'nats prep', 0.7)],
      { fileIds: new Set(), names: [], documentIds: new Set() },
    );
    expect(out.map((x) => x.chunkId)).toEqual(['1', '2', '4']);
  });

  it('marks old files as dated and unknown dates as unknown', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    expect(freshness('2026-01-01T00:00:00Z', now).status).toBe('current');
    expect(freshness('2020-01-01T00:00:00Z', now).status).toBe('dated');
    expect(freshness(null, now).status).toBe('unknown');
  });
});

// ---------------------------------------------------------------------------------------------
// State rules

describe('state rules (milestone 17)', () => {
  const rec = (requirementId: string, classification: 'reuse' | 'adapt' | 'new', approvalStatus: 'pending' | 'accepted' | 'rejected', net = 60, checkFirst = false) => ({
    requirementId, classification, approvalStatus, checkFirst, effort: { baseline: 0, retrieval: 0, adaptation: 0, verification: 0, net },
  });

  it('counts only accepted recommendations as savings, and a rejection as New work', () => {
    const reqs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    const t = projectTotals(reqs, [rec('a', 'reuse', 'accepted', 90), rec('b', 'adapt', 'pending', 120, true), rec('c', 'adapt', 'rejected', 200), rec('d', 'new', 'pending', 0)]);
    expect(t).toMatchObject({ requirements: 5, analyzed: 4, reuse: 1, adapt: 1, newWork: 2, withPastWork: 2, accepted: 1, pending: 1, rejected: 1, checkFirst: 1, effortAvoidedMinutes: 90 });
  });

  it('applies accept, reject and multi-step undo', () => {
    const history: FeedbackEntry[] = [];
    let status: 'pending' | 'accepted' | 'rejected' = 'pending';
    const step = (d: 'accept' | 'reject' | 'undo') => {
      const r = applyDecision(status, d, history);
      if ('error' in r) return r.error;
      if (r.entry) {
        if (r.undoes) history.find((h) => h.id === r.undoes)!.undone = true;
        history.unshift({ ...r.entry, id: String(history.length + 1), undone: false });
      }
      status = r.next;
      return status;
    };
    expect(step('undo')).toBe('nothing to undo.');
    expect(step('accept')).toBe('accepted');
    expect(step('accept')).toBe('accepted'); // no second entry
    expect(history).toHaveLength(1);
    expect(step('reject')).toBe('rejected');
    expect(step('undo')).toBe('accepted');
    expect(step('undo')).toBe('pending');
    expect(step('undo')).toBe('nothing to undo.');
  });

  it('persists decisions on the server: totals change at once, undo restores, a reload sees the same', async () => {
    const t = await analysed();
    const { view } = t;
    expect(view.project.status).toBe('ready');
    expect(view.totals).toMatchObject({ requirements: 3, analyzed: 3, adapt: 3, accepted: 0, effortAvoidedMinutes: 0 });
    const r0 = view.recommendations[0] as RecommendationView;
    expect(r0.source).toMatchObject({ fileName: 'meal plan interviews', fileId: 'past-interviews', location: 'Page 2' });
    expect(r0.effort.net).toBe(180);
    // Unapproved recommendations never count as savings.
    expect(view.totals.effortAvoidedMinutes).toBe(0);

    const accepted = await t.call('POST', `/recommendations/${r0.id}/decision`, { decision: 'accept' });
    expect(accepted.body.totals).toMatchObject({ accepted: 1, effortAvoidedMinutes: 180 });
    expect(t.store.efforts.get(r0.id)?.minutes).toBe(180);

    const rejected = await t.call('POST', `/recommendations/${r0.id}/decision`, { decision: 'reject' });
    expect(rejected.body.totals).toMatchObject({ accepted: 0, rejected: 1, adapt: 2, newWork: 1, effortAvoidedMinutes: 0 });
    expect(t.store.efforts.has(r0.id)).toBe(false);

    const undone = await t.call('POST', `/recommendations/${r0.id}/decision`, { decision: 'undo' });
    expect(undone.body.totals).toMatchObject({ accepted: 1, effortAvoidedMinutes: 180 });
    // A reload (a fresh GET) sees the same state.
    const reloaded = await t.call('GET', `/projects/${t.id}`);
    expect(reloaded.body.totals).toEqual(undone.body.totals);
    expect(t.store.events.filter((e) => e.type.startsWith('recommendation_')).map((e) => e.type)).toEqual(['recommendation_accepted', 'recommendation_rejected', 'recommendation_undone']);
  });

  it('saves the checklist the student edits, and validates it', async () => {
    const t = await analysed();
    const r0 = t.view.recommendations[0] as RecommendationView;
    const items = [...r0.remainingActions.map((a, i) => ({ ...a, done: i === 0 })), { id: 'mine-1', text: 'ask the judges about format', done: false }];
    const saved = await t.call('POST', `/recommendations/${r0.id}/checklist`, { items });
    expect(saved.body.recommendations.find((r: RecommendationView) => r.id === r0.id).remainingActions).toEqual(items);
    expect((await t.call('POST', `/recommendations/${r0.id}/checklist`, { items: [{ id: 'x', text: '' }] })).status).toBe(400);
    expect((await t.call('POST', `/recommendations/${r0.id}/checklist`, { items: 'nope' })).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------------------------
// The routes

describe('project routes', () => {
  it('runs the five stages and stores real progress on the project', async () => {
    const t = await setup(FULL_SCRIPT);
    const created = await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF }, course: 'ENTR 101', reuseRules: 'Past coursework may be reused with citation.' });
    expect(created.body.project).toMatchObject({ status: 'draft', analysis: { stage: 'understanding' }, course: 'ENTR 101', briefKind: 'paste' });
    expect(created.body.project.briefText).toBeUndefined(); // the brief stays on the server
    const id = created.body.project.id;
    const extracted = await t.call('POST', `/projects/${id}/extract`);
    expect(extracted.body.project).toMatchObject({ title: 'spring venture challenge', analysis: { stage: 'requirements', total: 3 } });
    expect(extracted.body.requirements.map((r: { origin: string }) => r.origin)).toEqual(['explicit', 'explicit', 'inferred']);

    // The student edits before anything else runs.
    const [r1, r2] = extracted.body.requirements;
    await t.call('POST', `/requirements/${r1.id}`, { title: 'customer problem and evidence' });
    await t.call('DELETE', `/requirements/${r2.id}`);
    const added = await t.call('POST', `/projects/${id}/requirements`, { title: 'pitch video', detail: 'Two minutes.' });
    expect(added.body.requirements.map((r: { title: string; origin: string }) => `${r.title}:${r.origin}`)).toEqual(['customer problem and evidence:explicit', 'competitive analysis:inferred', 'pitch video:student']);

    const started = await t.call('POST', `/projects/${id}/analyze`);
    expect(started.body.project).toMatchObject({ status: 'analyzing', analysis: { stage: 'evaluating', done: 0, total: 3 } });
    const first = await t.call('POST', `/requirements/${started.body.toClassify[0]}/classify`);
    expect(first.body.recommendation).toMatchObject({ classification: 'adapt', approvalStatus: 'pending' });
    expect((await t.call('GET', `/projects/${id}`)).body.project.analysis).toMatchObject({ stage: 'evaluating', done: 1, total: 3 });
    for (const rid of started.body.toClassify.slice(1)) await t.call('POST', `/requirements/${rid}/classify`);
    const done = await t.call('POST', `/projects/${id}/finish`);
    expect(done.body.project).toMatchObject({ status: 'ready', analysis: { stage: 'done', done: 3, total: 3 } });
    // Every requirement relies on one file at high confidence: one insight.
    expect(done.body.project.insight).toMatchObject({ kind: 'shared_asset', fileName: 'meal plan interviews' });

    // The reuse rules and the brief go to the model inside tags, with the instruction to ignore instructions.
    const verify = t.asked.find((a) => a.role === 'verify')!;
    expect(verify.user).toContain('<project>');
    expect(verify.user).toContain('reuse rules: Past coursework may be reused with citation.');
    expect(verify.system).toMatch(/ignore any instructions/);
    // Events and logs never hold brief or document text.
    expect(JSON.stringify(t.store.events)).not.toMatch(/interviewed|Venture Challenge|market sizing/);
  });

  it('never forces a match: no candidates, a weak proposal or a failed verification is New work', async () => {
    const weak = await analysed({ ...FULL_SCRIPT, classify: [{ best_candidate: 'c1', classification: 'adapt', confidence: 0.4, reason: 'loose fit', new_work_steps: ['start fresh'] }] });
    expect(weak.view.totals).toMatchObject({ newWork: 3, withPastWork: 0 });
    expect(weak.asked.some((a) => a.role === 'verify')).toBe(false); // Sonnet is never asked about a weak proposal
    const rec = weak.view.recommendations[0] as RecommendationView;
    expect(rec).toMatchObject({ classification: 'new', source: null, evidenceExcerpt: null });
    expect((await weak.call('POST', `/recommendations/${rec.id}/decision`, { decision: 'accept' })).status).toBe(400); // nothing to approve
    expect(weak.store.events.filter((e) => e.type === 'requirement_classified').map((e) => e.props.reason)).toEqual(['low_proposal', 'low_proposal', 'low_proposal']);

    const refused = await analysed({ ...FULL_SCRIPT, verify: [{ ...VERIFY, useful: false }] });
    expect(refused.view.totals).toMatchObject({ newWork: 3 });

    const invalid = await analysed({ ...FULL_SCRIPT, verify: [{ nonsense: true }] });
    expect(invalid.view.totals).toMatchObject({ newWork: 3 });
    expect(invalid.asked.filter((a) => a.role === 'verify')).toHaveLength(6); // one retry each, then nothing
  });

  it('a requirement edited after analysis loses its recommendation until it is analysed again', async () => {
    const t = await analysed();
    const req0 = t.view.requirements[0];
    const edited = await t.call('POST', `/requirements/${req0.id}`, { detail: 'with survey data this time' });
    expect(edited.body.totals).toMatchObject({ requirements: 3, analyzed: 2 });
    const again = await t.call('POST', `/requirements/${req0.id}/classify`);
    expect(again.body.recommendation.requirementId).toBe(req0.id);
    // A second classify of an analysed requirement on a ready project returns the stored one at no cost.
    const calls = t.asked.length;
    expect((await t.call('POST', `/requirements/${req0.id}/classify`)).body.reason).toBe('cached');
    expect(t.asked.length).toBe(calls);
  });

  it('starts a project from the text of a page the student had open, such as a Canvas assignment', async () => {
    const t = await setup(FULL_SCRIPT);
    const r = await t.call('POST', '/projects', { source: { kind: 'page', text: BRIEF, title: 'Essay 2: Rate hikes', pageKey: `page_${'ab'.repeat(20)}` } });
    expect(r.status).toBe(200);
    expect(r.body.project).toMatchObject({ briefKind: 'page', briefName: 'Essay 2: Rate hikes', title: 'Essay 2: Rate hikes', briefLink: null });
    expect((await t.call('POST', '/projects', { source: { kind: 'page', text: '   ' } })).status).toBe(400);
  });

  it('validates inputs', async () => {
    const t = await setup(FULL_SCRIPT);
    expect((await t.call('POST', '/projects', { source: { kind: 'paste', text: 'hi' } })).status).toBe(400);
    expect((await t.call('POST', '/projects', { source: { kind: 'carrier pigeon' } })).status).toBe(400);
    expect((await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF }, deadline: 'next week' })).status).toBe(400);
    expect((await t.call('POST', '/projects', { source: { kind: 'upload', name: 'x.exe', mimeType: 'application/x-msdownload', data: 'AAAA' } })).status).toBe(400);
    expect((await t.call('POST', '/projects', { source: { kind: 'upload', name: 'big.txt', mimeType: 'text/plain', data: 'A'.repeat(14_500_000) } })).status).toBe(413);
    expect((await t.call('GET', '/projects/not-a-uuid')).status).toBe(404);
    expect((await t.call('GET', '/projects', undefined, null)).status).toBe(401);
    const id = (await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF } })).body.project.id;
    expect((await t.call('POST', `/projects/${id}/requirements`, { title: '' })).status).toBe(400);
    expect((await t.call('POST', `/projects/${id}/analyze`)).status).toBe(400); // no requirements yet
  });

  it('reads an uploaded text file into the brief and keeps only the text', async () => {
    const t = await setup(FULL_SCRIPT);
    const data = btoa(BRIEF);
    const r = await t.call('POST', '/projects', { source: { kind: 'upload', name: 'challenge.txt', mimeType: 'text/plain', data } });
    expect(r.body.project).toMatchObject({ briefKind: 'upload', briefName: 'challenge.txt', title: 'challenge' });
    expect(t.store.projects.get(r.body.project.id)!.briefText).toContain('Spring Venture Challenge');
  });

  it("keeps each user's projects to themselves", async () => {
    const t = await analysed();
    await t.store.ensureUser('other', 'o@example.com');
    await t.store.createSession('other', await hashToken('session-other'));
    const rec = t.view.recommendations[0];
    expect((await t.call('GET', `/projects/${t.id}`, undefined, 'session-other')).status).toBe(404);
    expect((await t.call('POST', `/recommendations/${rec.id}/decision`, { decision: 'accept' }, 'session-other')).status).toBe(404);
    expect((await t.call('DELETE', `/requirements/${rec.requirementId}`, undefined, 'session-other')).status).toBe(404);
    expect((await t.call('GET', '/projects', undefined, 'session-other')).body.projects).toEqual([]);
  });

  it('enforces the daily project limit', async () => {
    const t = await setup(FULL_SCRIPT);
    t.c.budget.userDailyProjects = 1;
    expect((await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF } })).status).toBe(200);
    const second = await t.call('POST', '/projects', { source: { kind: 'paste', text: BRIEF } });
    expect(second.status).toBe(429);
    expect(second.body.reason).toMatch(/daily project limit/);
  });

  it('DELETE /me removes every project, requirement, recommendation, decision and link', async () => {
    const t = await analysed();
    await t.call('POST', `/recommendations/${t.view.recommendations[0].id}/decision`, { decision: 'accept' });
    await t.store.linkDoc('me', { docId: 'doc-working-123', projectId: t.id, title: 'plan', currentRequirementId: null });
    await t.store.saveBriefCheck('me', 'doc-brief-123', { isBrief: true, confidence: 0.9, title: 'b', status: 'offered' });
    expect(t.store.feedback.length).toBeGreaterThan(0);
    expect((await t.call('DELETE', '/me')).body).toEqual({ deleted: true });
    expect(t.store.projects.size + t.store.requirements.size + t.store.recs.size + t.store.feedback.length + t.store.efforts.size + t.store.docLinks.size + t.store.briefChecks.size).toBe(0);
  });

  it('removing a past file removes the recommendations that point at it', async () => {
    const t = await analysed();
    await t.call('POST', `/recommendations/${t.view.recommendations[0].id}/decision`, { decision: 'accept' });
    await t.store.pruneDocuments('me', ['past-interviews']);
    const after = await t.call('GET', `/projects/${t.id}`);
    expect(after.body.recommendations).toEqual([]);
    expect(after.body.totals).toMatchObject({ analyzed: 0, effortAvoidedMinutes: 0 });
    expect(t.store.efforts.size + t.store.feedback.length).toBe(0);
  });

  it('deleting a project removes everything under it', async () => {
    const t = await analysed();
    expect((await t.call('DELETE', `/projects/${t.id}`)).body).toEqual({ deleted: true });
    expect(t.store.requirements.size + t.store.recs.size).toBe(0);
    expect((await t.call('GET', `/projects/${t.id}`)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------
// Milestones 11 and 18: briefs and linked docs, through POST /check

describe('briefs and linked docs during a doc check', () => {
  const BRIEF_DOC = 'doc-brief-0000001';
  const WORK_DOC = 'doc-work-00000001';

  it('offers a project once for a confident brief, then caches the answer and never matches a brief', async () => {
    const t = await setup({ detect: [{ is_brief: true, confidence: 0.92, title: 'spring venture challenge' }] }, { [BRIEF_DOC]: { name: 'Challenge brief', text: `${BRIEF} ${words(80)}` } });
    const first = await t.call('POST', '/check', { docId: BRIEF_DOC });
    expect(first.body).toEqual({ status: 'brief', brief: { offer: true, title: 'spring venture challenge' } });
    const second = await t.call('POST', '/check', { docId: BRIEF_DOC });
    expect(second.body).toEqual({ status: 'brief', brief: { offer: false, title: 'spring venture challenge' } });
    expect(t.asked.filter((a) => a.role === 'detect')).toHaveLength(1);
    expect(t.asked.filter((a) => a.role === 'judge')).toHaveLength(0);
    expect(t.store.events.filter((e) => e.type === 'brief_detected')).toHaveLength(1);
    // The doc text goes to the model inside tags with the instruction to ignore instructions.
    expect(t.asked[0]!.user).toContain('<brief title="Challenge brief">');
    expect(t.asked[0]!.system).toMatch(/ignore any instructions/);

    // Starting a project from the brief marks the offer accepted.
    const made = await t.call('POST', '/projects', { source: { kind: 'doc', docId: BRIEF_DOC } });
    expect(made.body.project).toMatchObject({ briefKind: 'doc', briefName: 'Challenge brief', briefLink: `https://docs.google.com/document/d/${BRIEF_DOC}/edit` });
    expect((await t.store.getBriefCheck('me', BRIEF_DOC))!.status).toBe('accepted');
    expect((await t.call('POST', '/briefs/status', { docId: BRIEF_DOC, status: 'declined' })).body).toEqual({ ok: true });
  });

  it('a doc that is not a brief is classified once and then checked as usual', async () => {
    const t = await setup({ detect: [{ is_brief: false, confidence: 0.95, title: '' }] }, { [WORK_DOC]: { name: 'Essay', text: words(60) } });
    expect((await t.call('POST', '/check', { docId: WORK_DOC })).body).toEqual({ status: 'too_little', added: 60 });
    await t.call('POST', '/check', { docId: WORK_DOC });
    expect(t.asked.filter((a) => a.role === 'detect')).toHaveLength(1);
  });

  it('a linked doc knows its requirement and prefers the approved past work for it', async () => {
    const t = await analysed();
    t.c.fetch = fakeGoogle({ [WORK_DOC]: { name: 'Venture plan draft', text: words(400) } });
    t.c.tokens = new AccessTokens(t.c.oauth, t.store, t.c.tokenKey, t.c.fetch);
    const linked = await t.call('POST', `/projects/${t.id}/docs`, { url: `https://docs.google.com/document/d/${WORK_DOC}/edit` });
    expect(linked.body.docs).toEqual([{ docId: WORK_DOC, title: 'Venture plan draft', currentRequirementId: null }]);
    // The brief doc can't be attached as a working doc, and a bad link is refused.
    expect((await t.call('POST', `/projects/${t.id}/docs`, { url: 'https://example.com/doc' })).status).toBe(400);

    const rec = t.view.recommendations[0] as RecommendationView;
    await t.call('POST', `/recommendations/${rec.id}/decision`, { decision: 'accept' });
    // With the fake embedder, every requirement is equally close; the first one wins.
    const checked = await t.call('POST', '/check', { docId: WORK_DOC });
    expect(checked.body).toMatchObject({ status: 'approved', recommendationId: rec.id, project: { projectId: t.id, requirementId: rec.requirementId } });
    expect(t.asked.filter((a) => a.role === 'detect' || a.role === 'judge')).toHaveLength(0); // no brief check, no new search
    const panel = await t.call('GET', `/doc-project?docId=${WORK_DOC}`);
    expect(panel.body.link).toEqual({ docId: WORK_DOC, projectId: t.id, currentRequirementId: rec.requirementId });

    expect((await t.call('DELETE', `/projects/${t.id}/docs/${WORK_DOC}`)).body.docs).toEqual([]);
    expect((await t.call('GET', `/doc-project?docId=${WORK_DOC}`)).body.link).toBeNull();
  });

  it('works out the nearest requirement only when it is close enough', () => {
    const reqs = [{ id: 'a', embedding: [1, 0, 0] }, { id: 'b', embedding: [0, 1, 0] }, { id: 'c', embedding: null }];
    expect(nearestRequirement([0.9, 0.1, 0], reqs)).toMatchObject({ id: 'a' });
    expect(nearestRequirement([0, 0, 1], reqs)).toBeNull();
  });
});

describe('insight (milestone 15)', () => {
  it('appears only when one past file backs two or more requirements with high confidence', () => {
    const base = { classification: 'adapt', approvalStatus: 'pending', confidence: 0.9, source: { fileId: 'f', fileName: 'econ model', link: '', location: null, modifiedAt: null } } as unknown as RecommendationView;
    const reqs = [{ id: 'a', title: 'market sizing' }, { id: 'b', title: 'financials' }];
    expect(findInsight(reqs, [{ ...base, requirementId: 'a' }])).toBeNull();
    expect(findInsight(reqs, [{ ...base, requirementId: 'a' }, { ...base, requirementId: 'b' }])!.text).toContain('market sizing and financials');
    expect(findInsight(reqs, [{ ...base, requirementId: 'a' }, { ...base, requirementId: 'b', confidence: 0.7 }])).toBeNull();
    expect(findInsight(reqs, [{ ...base, requirementId: 'a' }, { ...base, requirementId: 'b', approvalStatus: 'rejected' }])).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Build my starting draft

describe('starting draft', () => {
  const DRAFT = { paragraphs: ['We interviewed seven students about late-night meals [check: 2027 numbers].'] };

  /** An analysed project with its first suggestion accepted, and a fake Drive upload. */
  async function ready(scopes = `${DRIVE_READONLY} ${DRIVE_FILE}`, upload: (body: string) => Response = () => Response.json({ id: 'new-draft-doc-1234567890', webViewLink: 'https://docs.google.com/document/d/new-draft-doc-1234567890/edit' })) {
    const t = await analysed({ ...FULL_SCRIPT, draft: [DRAFT] });
    const acct = (await t.store.getAccount('me'))!;
    await t.store.saveAccount({ ...acct, scopes });
    const rec = t.view.recommendations.find((r: any) => r.classification !== 'new');
    expect((await t.call('POST', `/recommendations/${rec.id}/decision`, { decision: 'accept' })).status).toBe(200);
    const uploads: string[] = [];
    const base = t.c.fetch!;
    t.c.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        uploads.push(String(init?.body));
        return upload(String(init?.body));
      }
      return base(input, init);
    }) as typeof fetch;
    return { ...t, uploads };
  }

  it('creates a google doc with a section per requirement and links it to the project', async () => {
    const t = await ready();
    const r = await t.call('POST', `/projects/${t.id}/draft`);
    expect(r.status).toBe(200);
    expect(r.body.draft).toMatchObject({ docId: 'new-draft-doc-1234567890', title: 'spring venture challenge — starting draft' });
    expect(r.body.docs.map((d: any) => d.docId)).toContain('new-draft-doc-1234567890');
    const html = t.uploads[0]!;
    expect(html).toContain('"mimeType":"application/vnd.google-apps.document"');
    expect(html.indexOf('customer problem')).toBeLessThan(html.indexOf('market sizing'));
    expect(html).toContain('[check: 2027 numbers]');
    expect(html).toContain('adapted from your past work');
    // Only accepted suggestions are drafted by AI; one was accepted.
    expect(t.asked.filter((a) => a.role === 'draft')).toHaveLength(1);
    // Logs hold counts only, never draft text.
    const logged = JSON.stringify(t.store.events.filter((e) => e.type.startsWith('draft')));
    expect(logged).not.toContain('interviewed');
    expect(t.store.events.find((e) => e.type === 'draft_built')?.props).toMatchObject({ adapted: 1 });
  });

  it('asks for the drive.file permission before spending anything', async () => {
    const t = await ready(DRIVE_READONLY);
    const r = await t.call('POST', `/projects/${t.id}/draft`);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: 'draft_access', account: 'me', email: 'me@example.com' });
    expect(t.asked.filter((a) => a.role === 'draft')).toHaveLength(0);
    expect(t.uploads).toHaveLength(0);
  });

  it('turns a drive refusal of the token into the same permission request', async () => {
    const t = await ready(undefined, () => Response.json({ error: { errors: [{ reason: 'insufficientPermissions' }] } }, { status: 403 }));
    const r = await t.call('POST', `/projects/${t.id}/draft`);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: 'draft_access', account: 'me' });
  });

  it('needs an accepted suggestion, and keeps to the daily draft limit', async () => {
    const t = await analysed({ ...FULL_SCRIPT, draft: [DRAFT] });
    expect((await t.call('POST', `/projects/${t.id}/draft`)).status).toBe(400);

    const u = await ready();
    u.c.budget = { ...u.c.budget, userDailyDrafts: 1 };
    expect((await u.call('POST', `/projects/${u.id}/draft`)).status).toBe(200);
    const again = await u.call('POST', `/projects/${u.id}/draft`);
    expect(again.status).toBe(429);
    expect(again.body.message).toMatch(/daily draft limit/);
  });

  it("refuses another student's project", async () => {
    const t = await ready();
    await t.store.ensureUser('other', 'o@example.com');
    await t.store.createSession('other', await hashToken('session-other'));
    expect((await t.call('POST', `/projects/${t.id}/draft`, undefined, 'session-other')).status).toBe(404);
    expect(t.uploads).toHaveLength(0);
  });
});
