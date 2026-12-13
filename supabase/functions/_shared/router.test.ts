import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, hashToken, importTokenKey } from './crypto.ts';
import { DRIVE_READONLY } from './google.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';
import { AccessTokens, type OAuthConfig } from './oauth.ts';
import { MAX_PAGE_TEXT, handle, parsePageInput, routePath, type Context } from './router.ts';

const KEY_B64 = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const oauth: OAuthConfig = { clientId: 'web-client', clientSecret: 'shh', extensionId: 'bjaglgnbdhehinkophjalcihimeofann' };
const REDIRECT = 'https://bjaglgnbdhehinkophjalcihimeofann.chromiumapp.org/';

const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const idToken = (claims: Record<string, unknown>) => `h.${b64url({ iss: 'https://accounts.google.com', aud: 'web-client', exp: 9e9, ...claims })}.sig`;

/** A fake Google: codes map to accounts; refresh tokens mint access tokens; Drive answers listing and files. */
function fakeGoogle(opts: { scope?: string; aud?: string; noRefresh?: boolean; revokedRefresh?: Set<string>; doc?: { text: string; reader: string; mimeType?: string } } = {}) {
  const calls: string[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url.split('?')[0]!);
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(String(init?.body));
      if (form.get('grant_type') === 'authorization_code') {
        const code = form.get('code')!; // "code-<sub>"
        if (code === 'bad') return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
        const sub = code.slice(5);
        return Response.json({
          access_token: `at-${sub}`,
          expires_in: 3600,
          scope: opts.scope ?? `openid email ${DRIVE_READONLY}`,
          id_token: idToken({ sub, email: `${sub}@example.com`, aud: opts.aud ?? 'web-client' }),
          ...(opts.noRefresh ? {} : { refresh_token: `rt-${sub}` }),
        });
      }
      const rt = form.get('refresh_token')!;
      if (opts.revokedRefresh?.has(rt)) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
      return Response.json({ access_token: `at-${rt.slice(3)}`, expires_in: 3600 });
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return new Response('{}');
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      const folders = decodeURIComponent(url).includes('folder');
      return Response.json({ files: folders ? [{ id: 'folder-1', name: 'F', mimeType: 'application/vnd.google-apps.folder', modifiedTime: 't' }] : [{ id: 'file-aaaaaaaaaa', name: 'Essay', mimeType: 'text/plain', modifiedTime: '2026-01-01T00:00:00Z', parents: ['folder-1'] }] });
    }
    const docMatch = url.match(/\/drive\/v3\/files\/(doc-open-[\w-]+)(\/export)?\?/);
    if (docMatch && opts.doc) {
      // Only the reader's access token can see the open doc.
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth !== `Bearer at-${opts.doc.reader}`) return new Response('not found', { status: 404 });
      if (docMatch[2]) return new Response(opts.doc.text);
      return Response.json({ id: docMatch[1], name: 'Venture plan', mimeType: opts.doc.mimeType ?? 'application/vnd.google-apps.document', modifiedTime: 't' });
    }
    if (url.includes('/drive/v3/files/file-aaaaaaaaaa?fields')) {
      return Response.json({ id: 'file-aaaaaaaaaa', name: 'Essay', mimeType: 'text/plain', modifiedTime: '2026-01-01T00:00:00Z' });
    }
    if (url.includes('/drive/v3/files/file-aaaaaaaaaa?alt=media')) return new Response('short text');
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

async function ctx(store = new MemoryStore(), google = fakeGoogle(), chat: Context['chat'] = { complete: async () => { throw new Error('no chat in this test'); } }): Promise<Context> {
  const tokenKey = await importTokenKey(KEY_B64);
  return {
    store,
    embedder: { model: 'fake', dimensions: 3, embed: async (t) => ({ vectors: t.map(() => [1, 2, 3]), tokens: 0, costCents: 0 }) },
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000, userDailyChecks: 60, userDailyProjects: 10 },
    chat,
    oauth,
    tokenKey,
    tokens: new AccessTokens(oauth, store, tokenKey, google.f),
    fetch: google.f,
  };
}

const req = (method: string, path: string, body?: unknown, session?: string) =>
  new Request(`https://x.supabase.co/functions/v1/api${path}`, {
    method,
    headers: { ...(session ? { Authorization: `Bearer ${session}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const signIn = (c: Context, sub: string, session?: string, redirectUri = REDIRECT) =>
  handle(req('POST', '/auth/google', { code: `code-${sub}`, codeVerifier: 'v', redirectUri }, session), c);

const docBase = { sourceId: 's', name: 'n', mimeType: 'text/plain', link: null, modifiedAt: '2026-01-01T00:00:00Z', contentHash: 'h', wordCount: 100, permissionNote: null, status: 'indexed' as const, error: null };
const chunk = { position: 0, charStart: 0, charEnd: 1, content: 'x', words: 1, location: null, embedding: [1, 2, 3] };

describe('routes', () => {
  it('maps function URLs to routes', () => {
    expect(routePath('https://x.supabase.co/functions/v1/api/ingest')).toBe('/ingest');
    expect(routePath('https://x.supabase.co/functions/v1/api')).toBe('/');
  });

  it('requires a Compound session', async () => {
    const c = await ctx();
    expect((await handle(req('GET', '/me'), c)).status).toBe(401);
    expect((await handle(req('GET', '/me', undefined, 'made-up'), c)).status).toBe(401);
  });
});

describe('sign-in and accounts', () => {
  it('signs a new user in, stores only the session hash and an encrypted refresh token', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const r = await signIn(c, 'school');
    expect(r.status).toBe(200);
    const out = (await r.json()) as { session: string; user: { id: string; email: string }; accounts: { sub: string }[] };
    expect(out.user).toEqual({ id: 'school', email: 'school@example.com' });
    expect(out.accounts.map((a) => a.sub)).toEqual(['school']);
    expect(store.sessions.get(await hashToken(out.session))).toBe('school');
    expect([...store.sessions.keys()]).not.toContain(out.session);
    const enc = store.accounts.get('school')!.refreshTokenEnc;
    expect(enc).not.toContain('rt-school');
    expect(await decryptSecret(c.tokenKey, enc)).toBe('rt-school');
    const me = await (await handle(req('GET', '/me', undefined, out.session), c)).json();
    expect(me.user.email).toBe('school@example.com');
  });

  it('adds a second Google account to the signed-in user', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'school')).json()) as { session: string };
    const r = await signIn(c, 'personal', session);
    const out = (await r.json()) as { session?: string; accounts: { sub: string }[] };
    expect(out.session).toBeUndefined();
    expect(out.accounts.map((a) => a.sub).sort()).toEqual(['personal', 'school']);
    expect(store.accounts.get('personal')!.owner).toBe('school');
    expect(store.users.has('personal')).toBe(false);
  });

  it('signing in again with a linked account logs into the same user', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'school')).json()) as { session: string };
    await signIn(c, 'personal', session);
    const again = (await (await signIn(c, 'personal')).json()) as { user: { id: string }; session: string };
    expect(again.user.id).toBe('school');
    expect(again.session).toBeTruthy();
  });

  it('refuses an account already linked to another Compound user', async () => {
    const c = await ctx();
    await signIn(c, 'alice');
    const { session } = (await (await signIn(c, 'bob')).json()) as { session: string };
    const r = await signIn(c, 'alice', session);
    expect(r.status).toBe(409);
  });

  it('rejects a redirect URI from another extension, a foreign client, and missing Drive access', async () => {
    expect((await signIn(await ctx(), 'x', undefined, 'https://evil.chromiumapp.org/')).status).toBe(400);
    expect((await signIn(await ctx(new MemoryStore(), fakeGoogle({ aud: 'other' })), 'x')).status).toBe(401);
    expect((await signIn(await ctx(new MemoryStore(), fakeGoogle({ scope: 'openid email' })), 'x')).status).toBe(403);
    expect((await signIn(await ctx(new MemoryStore(), fakeGoogle({ noRefresh: true })), 'x')).status).toBe(400);
  });

  it('logout ends only that session', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'a')).json()) as { session: string };
    await handle(req('POST', '/auth/logout', {}, session), c);
    expect((await handle(req('GET', '/me', undefined, session), c)).status).toBe(401);
    expect(store.accounts.has('a')).toBe(true);
  });
});

describe('drive and ingest', () => {
  it('lists Drive for an owned account and refuses another user\'s account', async () => {
    const c = await ctx();
    const { session } = (await (await signIn(c, 'alice')).json()) as { session: string };
    await signIn(c, 'bob');
    const ok = await handle(req('GET', '/drive/files?account=alice', undefined, session), c);
    const body = (await ok.json()) as { files: { id: string }[]; folders: { id: string }[] };
    expect(body.files.map((f) => f.id)).toEqual(['file-aaaaaaaaaa']);
    expect(body.folders.map((f) => f.id)).toEqual(['folder-1']);
    expect((await handle(req('GET', '/drive/files?account=bob', undefined, session), c)).status).toBe(404);
    expect((await handle(req('POST', '/ingest', { account: 'bob', fileId: 'file-aaaaaaaaaa' }, session), c)).status).toBe(404);
  });

  it('ingests through the named account and records it on the document', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'alice')).json()) as { session: string };
    const r = await handle(req('POST', '/ingest', { account: 'alice', fileId: 'file-aaaaaaaaaa' }, session), c);
    expect(r.status).toBe(200);
    expect([...store.docs.values()][0]!.accountSub).toBe('alice');
    expect((await handle(req('POST', '/ingest', { account: 'alice', fileId: '../etc' }, session), c)).status).toBe(400);
  });

  it('reports account_reconnect when Google revoked the refresh token', async () => {
    const store = new MemoryStore();
    const revoked = new Set<string>();
    const c = await ctx(store, fakeGoogle({ revokedRefresh: revoked }));
    const { session } = (await (await signIn(c, 'alice')).json()) as { session: string };
    revoked.add('rt-alice');
    const r = await handle(req('GET', '/drive/files?account=alice', undefined, session), c);
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ error: 'account_reconnect', account: 'alice' });
    expect(store.accounts.get('alice')!.needsReconnect).toBe(true);
  });
});

describe('deletion', () => {
  it('DELETE /accounts/:sub removes only that account\'s documents', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'school')).json()) as { session: string };
    await signIn(c, 'personal', session);
    await store.saveDocument({ ...docBase, owner: 'school', accountSub: 'school', fileId: 'f1' }, [chunk]);
    await store.saveDocument({ ...docBase, owner: 'school', accountSub: 'personal', fileId: 'f2' }, [chunk]);
    const r = await handle(req('DELETE', '/accounts/personal', undefined, session), c);
    expect(await r.json()).toMatchObject({ deletedUser: false, accounts: [{ sub: 'school' }] });
    expect([...store.docs.values()].map((d) => d.fileId)).toEqual(['f1']);
    expect(store.chunks).toHaveLength(1);
    expect(store.accounts.has('personal')).toBe(false);
  });

  it('removing the last account deletes the user', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'solo')).json()) as { session: string };
    const r = await handle(req('DELETE', '/accounts/solo', undefined, session), c);
    expect(await r.json()).toMatchObject({ deletedUser: true });
    expect(store.users.has('solo')).toBe(false);
    expect(store.sessions.size).toBe(0);
  });

  it('DELETE /me removes every document, chunk, event, account and session of that user only', async () => {
    const store = new MemoryStore();
    const google = fakeGoogle();
    const c = await ctx(store, google);
    const { session } = (await (await signIn(c, 'user-1')).json()) as { session: string };
    await signIn(c, 'user-1b', session);
    await signIn(c, 'user-2');
    await store.saveDocument({ ...docBase, owner: 'user-1', accountSub: 'user-1', fileId: 'f1' }, [chunk]);
    await store.saveDocument({ ...docBase, owner: 'user-2', accountSub: 'user-2', fileId: 'f2' }, [chunk]);
    await store.logEvent('user-1', 'indexed_file', {});
    const r = await handle(req('DELETE', '/me', undefined, session), c);
    expect(r.status).toBe(200);
    expect([...store.docs.values()].map((d) => d.owner)).toEqual(['user-2']);
    expect(store.chunks.map((x) => x.owner)).toEqual(['user-2']);
    expect(store.events).toHaveLength(0);
    expect(store.users.has('user-1')).toBe(false);
    expect([...store.accounts.keys()]).toEqual(['user-2']);
    expect([...store.sessions.values()]).toEqual(['user-2']);
    expect(google.calls.filter((u) => u.endsWith('/revoke'))).toHaveLength(2);
  });

  it('prune removes only the listed files of the caller and account', async () => {
    const store = new MemoryStore();
    const c = await ctx(store);
    const { session } = (await (await signIn(c, 'user-1')).json()) as { session: string };
    await store.saveDocument({ ...docBase, owner: 'user-1', accountSub: 'user-1', fileId: 'f1' }, []);
    await store.saveDocument({ ...docBase, owner: 'user-1', accountSub: 'user-1', fileId: 'f2' }, []);
    await store.saveDocument({ ...docBase, owner: 'user-2', accountSub: 'user-2', fileId: 'f1' }, []);
    const r = await handle(req('POST', '/prune', { account: 'user-1', fileIds: ['f1'] }, session), c);
    expect(await r.json()).toEqual({ removed: 1 });
    expect(store.docs.size).toBe(2);
  });

  it('accepts only known client events', async () => {
    const c = await ctx();
    const { session } = (await (await signIn(c, 'a')).json()) as { session: string };
    expect((await handle(req('POST', '/events', { type: 'installed' }, session), c)).status).toBe(200);
    expect((await handle(req('POST', '/events', { type: 'anything' }, session), c)).status).toBe(400);
    // Events the server records itself can't be sent by the extension, so none is counted twice.
    expect((await handle(req('POST', '/events', { type: 'notification_shown' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/events', { type: 'check_run' }, session), c)).status).toBe(400);
  });
});

const words = (n: number, w = 'w') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');
const DOC = 'doc-open-1234567';
const NOT_A_BRIEF = { json: { is_brief: false, confidence: 0.95, title: '' } };

describe('checking the open doc', () => {
  const verdicts = { json: { results: [{ candidate_id: 'c1', useful: true, confidence: 0.9, why: 'Same method.', what_transfers: 'The survey.', what_must_change: 'The dates.' }] } };
  const confirm = { json: { useful: true, confidence: 0.9, why: 'Your survey answers this.', what_transfers: 'The survey.', what_must_change: 'The dates.', evidence_quote: 'past survey of 40 students' } };
  function chat(answers: object[]): Context['chat'] {
    // Brief detection (milestone 11) runs first on a doc not linked to a project: these docs are not briefs.
    return { complete: async (r) => ({ json: null, model: r.role, inputTokens: 1, outputTokens: 1, costCents: 0.01, stopReason: 'end_turn', ...(r.role === 'detect' ? NOT_A_BRIEF : answers.shift()) }) };
  }

  async function signedIn(text: string, answers: object[] = [], reader = 'personal') {
    const store = new MemoryStore();
    const c = await ctx(store, fakeGoogle({ doc: { text, reader } }), chat(answers));
    const { session } = (await (await signIn(c, 'school')).json()) as { session: string };
    await signIn(c, 'personal', session);
    await store.saveDocument({ ...docBase, owner: 'school', accountSub: 'school', fileId: 'past-1', name: 'Old report' }, [{ ...chunk, content: 'Our past survey of 40 students.' }]);
    return { store, c, session };
  }

  it('needs a session and a docId', async () => {
    const { c, session } = await signedIn(words(10));
    expect((await handle(req('POST', '/check', { docId: DOC }), c)).status).toBe(401);
    expect((await handle(req('POST', '/check', { docId: '../x' }, session), c)).status).toBe(400);
  });

  it('reads the doc through whichever linked account can open it, and stays quiet under 75 words', async () => {
    const { store, c, session } = await signedIn(words(60));
    const r = await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json();
    expect(r).toEqual({ status: 'too_little', added: 60 });
    expect(store.snapshots.get(`school|${DOC}`)?.accountSub).toBe('personal');
    // The snapshot keeps hashes and counts only, never the text.
    expect(JSON.stringify(store.snapshots.get(`school|${DOC}`))).not.toContain('w1');
  });

  it("reports not_readable when no linked account can open it, and never reads another user's docs", async () => {
    const { c, session } = await signedIn(words(400), [], 'stranger');
    expect(await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()).toEqual({ status: 'not_readable' });
  });

  it('runs matching once enough is written, and records the match', async () => {
    const { store, c, session } = await signedIn(words(400), [verdicts, confirm]);
    const r = (await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()) as { status: string; match: { id: string; fileName: string; evidenceExcerpt: string } };
    expect(r.status).toBe('match');
    expect(r.match).toMatchObject({ fileName: 'Old report', evidenceExcerpt: 'past survey of 40 students' });
    expect(r).toMatchObject({ notify: true });
    expect(store.events.filter((e) => e.type === 'notification_shown')).toHaveLength(1);
    expect(store.matches[0]).toMatchObject({ status: 'shown' });

    const list = (await (await handle(req('GET', `/matches?docId=${DOC}`, undefined, session), c)).json()) as { matches: { id: string }[] };
    expect(list.matches.map((m) => m.id)).toEqual([r.match.id]);

    expect((await handle(req('POST', '/matches/status', { id: r.match.id, status: 'not_useful' }, session), c)).status).toBe(200);
    expect(store.events.some((e) => e.type === 'not_useful')).toBe(true);
    expect((await handle(req('POST', '/matches/status', { id: r.match.id, status: 'deleted' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/matches/status', { id: r.match.id, status: 'shown' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/matches/status', { id: r.match.id, status: 'constructor' }, session), c)).status).toBe(400);
    // A not-useful verdict stays, even if the card is dismissed afterwards.
    await handle(req('POST', '/matches/status', { id: r.match.id, status: 'dismissed' }, session), c);
    expect(store.matches[0]!.status).toBe('not_useful');

    // The same text again is too little; nothing is re-sent to the AI.
    expect(await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()).toMatchObject({ status: 'too_little' });
  });

  it("can't change another user's match", async () => {
    const { c, session } = await signedIn(words(400), [verdicts, confirm]);
    const r = (await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()) as { match: { id: string } };
    const other = (await (await signIn(c, 'eve')).json()) as { session: string };
    expect((await handle(req('POST', '/matches/status', { id: r.match.id, status: 'dismissed' }, other.session), c)).status).toBe(404);
    expect(await (await handle(req('GET', `/matches?docId=${DOC}`, undefined, other.session), c)).json()).toEqual({ matches: [] });
  });

  it('keeps the baseline when over budget, so the text is checked later', async () => {
    const { store, c, session } = await signedIn(words(400));
    c.budget.userDailyChecks = 0;
    expect(await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()).toMatchObject({ status: 'budget' });
    expect(store.snapshots.size).toBe(0);
  });

  it('refuses anything but a Google Doc', async () => {
    const store = new MemoryStore();
    const c = await ctx(store, fakeGoogle({ doc: { text: 'x', reader: 'a', mimeType: 'application/pdf' } }));
    const { session } = (await (await signIn(c, 'a')).json()) as { session: string };
    expect((await handle(req('POST', '/check', { docId: DOC }, session), c)).status).toBe(400);
  });

  it('deleting the account or the user removes snapshots and matches', async () => {
    const { store, c, session } = await signedIn(words(400), [verdicts, confirm]);
    await handle(req('POST', '/check', { docId: DOC }, session), c);
    expect(store.matches).toHaveLength(1);
    await handle(req('DELETE', '/accounts/personal', undefined, session), c);
    expect(store.snapshots.size).toBe(0);
    await handle(req('DELETE', '/me', undefined, session), c);
    expect(store.matches).toHaveLength(0);
  });
});

describe('checking a page on another site', () => {
  const PAGE = `page_${'ab'.repeat(20)}`;
  const verdicts = { json: { results: [{ candidate_id: 'c1', useful: true, confidence: 0.9, why: 'Same method.', what_transfers: 'The survey.', what_must_change: 'The dates.' }] } };
  const confirm = { json: { useful: true, confidence: 0.9, why: 'Your survey answers this.', what_transfers: 'The survey.', what_must_change: 'The dates.', evidence_quote: 'past survey of 40 students' } };
  const BRIEF = { json: { is_brief: true, confidence: 0.95, title: 'Essay 2' } };
  function chat(answers: object[], detect: object = NOT_A_BRIEF): Context['chat'] {
    return { complete: async (r) => ({ json: null, model: r.role, inputTokens: 1, outputTokens: 1, costCents: 0.01, stopReason: 'end_turn', ...(r.role === 'detect' ? detect : answers.shift()) }) };
  }
  async function signedIn(answers: object[] = [], detect?: object) {
    const store = new MemoryStore();
    const c = await ctx(store, fakeGoogle({}), chat(answers, detect));
    const { session } = (await (await signIn(c, 'school')).json()) as { session: string };
    await store.saveDocument({ ...docBase, owner: 'school', accountSub: 'school', fileId: 'past-1', name: 'Old report' }, [{ ...chunk, content: 'Our past survey of 40 students.' }]);
    return { store, c, session };
  }
  const page = (text: string, extra: object = {}) => ({ pageKey: PAGE, url: 'https://school.instructure.com/courses/1/pages/x', title: 'Week 3 reflection', text, ...extra });

  it('validates the page key, address and text', async () => {
    const { c, session } = await signedIn();
    expect((await handle(req('POST', '/check-page', page(words(10))), c)).status).toBe(401);
    expect((await handle(req('POST', '/check-page', { ...page(words(10)), pageKey: 'page_xyz' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/check-page', { ...page(words(10)), url: 'http://insecure.example' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/check-page', { pageKey: PAGE }, session), c)).status).toBe(400);
    expect(parsePageInput({ pageKey: PAGE, text: 'x'.repeat(MAX_PAGE_TEXT + 10) }).text).toHaveLength(MAX_PAGE_TEXT);
  });

  it('stays quiet under 75 words and keeps only hashes of the page', async () => {
    const { store, c, session } = await signedIn();
    expect(await (await handle(req('POST', '/check-page', page(words(60)), session), c)).json()).toEqual({ status: 'too_little', added: 60 });
    const snap = store.snapshots.get(`school|${PAGE}`);
    expect(snap?.accountSub).toBeNull();
    expect(JSON.stringify(snap)).not.toContain('w1');
  });

  it('matches a page like a doc, records the match under the page key, and never logs its text', async () => {
    const { store, c, session } = await signedIn([verdicts, confirm]);
    const r = (await (await handle(req('POST', '/check-page', page(words(400)), session), c)).json()) as { status: string; notify: boolean; match: { fileName: string } };
    expect(r).toMatchObject({ status: 'match', notify: true, match: { fileName: 'Old report' } });
    const list = (await (await handle(req('GET', `/matches?docId=${PAGE}`, undefined, session), c)).json()) as { matches: unknown[] };
    expect(list.matches).toHaveLength(1);
    expect(JSON.stringify(store.events)).not.toContain('w1');
    expect(JSON.stringify(store.events)).not.toContain('instructure');
    // Nothing new: too little. Check now reads it all again.
    expect(await (await handle(req('POST', '/check-page', page(words(400)), session), c)).json()).toMatchObject({ status: 'too_little' });
  });

  it('offers a Canvas assignment as a brief instead of matching it', async () => {
    const { c, session } = await signedIn([], BRIEF);
    const r = await (await handle(req('POST', '/check-page', page(words(200), { briefHint: true }), session), c)).json();
    expect(r).toEqual({ status: 'brief', brief: { offer: true, title: 'Essay 2' } });
    // Without the hint (any other page), brief detection does not run.
    const plain = await (await handle(req('POST', '/check-page', { ...page(words(60)), pageKey: `page_${'cd'.repeat(20)}` }, session), c)).json();
    expect(plain).toEqual({ status: 'too_little', added: 60 });
  });

  it('reads nothing while paused', async () => {
    const { store, c, session } = await signedIn();
    await handle(req('POST', '/settings', { paused: true }, session), c);
    expect(await (await handle(req('POST', '/check-page', page(words(400)), session), c)).json()).toEqual({ status: 'paused' });
    expect(store.snapshots.size).toBe(0);
  });
});

describe('notification rules and settings (milestone 6)', () => {
  const verdicts = (confidence: number) => ({ json: { results: [{ candidate_id: 'c1', useful: true, confidence, why: 'w', what_transfers: 't', what_must_change: 'm' }] } });
  const confirm = (confidence: number) => ({ json: { useful: true, confidence, why: 'w', what_transfers: 't', what_must_change: 'm', evidence_quote: 'past survey' } });
  function chat(answers: object[]): Context['chat'] {
    // Brief detection (milestone 11) runs first on a doc not linked to a project: these docs are not briefs.
    return { complete: async (r) => ({ json: null, model: r.role, inputTokens: 1, outputTokens: 1, costCents: 0.01, stopReason: 'end_turn', ...(r.role === 'detect' ? NOT_A_BRIEF : answers.shift()) }) };
  }
  async function setup(answers: object[]) {
    const store = new MemoryStore();
    const c = await ctx(store, fakeGoogle({ doc: { text: words(400), reader: 'me' } }), chat(answers));
    const { session } = (await (await signIn(c, 'me')).json()) as { session: string };
    for (const n of [1, 2]) {
      await store.saveDocument({ ...docBase, owner: 'me', accountSub: 'me', fileId: `past-${n}`, name: `Old ${n}` }, [{ ...chunk, content: 'Our past survey of 40 students.' }]);
    }
    return { store, c, session };
  }

  it('stores and returns settings, validates them, and logs pause changes', async () => {
    const { store, c, session } = await setup([]);
    expect(await (await handle(req('GET', '/settings', undefined, session), c)).json()).toEqual({ settings: { paused: false, quietMode: false, excludedFolderIds: [] } });
    const r = await handle(req('POST', '/settings', { quietMode: true, paused: true, excludedFolderIds: ['folder-1'] }, session), c);
    expect(await r.json()).toEqual({ settings: { paused: true, quietMode: true, excludedFolderIds: ['folder-1'] } });
    expect(store.events.map((e) => e.type)).toEqual(expect.arrayContaining(['paused', 'settings_changed']));
    expect((await handle(req('POST', '/settings', { quietMode: 'loud' }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/settings', { excludedFolderIds: ["x' or 1=1"] }, session), c)).status).toBe(400);
    expect((await handle(req('POST', '/settings', { paused: false }), c)).status).toBe(401);
    const me = (await (await handle(req('GET', '/me', undefined, session), c)).json()) as { settings: { quietMode: boolean } };
    expect(me.settings.quietMode).toBe(true);
  });

  it('a paused student is never checked', async () => {
    const { c, session } = await setup([]);
    await handle(req('POST', '/settings', { paused: true }, session), c);
    expect(await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()).toEqual({ status: 'paused' });
  });

  it('quiet mode keeps a 0.85 match in the side panel but sends no card', async () => {
    const { store, c, session } = await setup([verdicts(0.85), confirm(0.85)]);
    await handle(req('POST', '/settings', { quietMode: true }, session), c);
    const r = (await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()) as { status: string; notify: boolean };
    expect(r).toMatchObject({ status: 'match', notify: false });
    expect(store.matches[0]).toMatchObject({ status: 'new' });
    expect(store.events.some((e) => e.type === 'notification_held' && e.props.reason === 'low_confidence')).toBe(true);
  });

  it('one card per doc per hour; a second match within the hour is held', async () => {
    const { store, c, session } = await setup([verdicts(0.9), confirm(0.9), verdicts(0.9), confirm(0.9)]);
    const first = (await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()) as { notify: boolean; match: { fileName: string } };
    expect(first.notify).toBe(true);
    // More text, so the doc is checked again; the first source is never matched twice for this doc.
    c.fetch = fakeGoogle({ doc: { text: `${words(400)}\n\n${words(400, 'z')}`, reader: 'me' } }).f;
    c.tokens = new AccessTokens(oauth, store, c.tokenKey, c.fetch);
    const second = (await (await handle(req('POST', '/check', { docId: DOC }, session), c)).json()) as { status: string; notify: boolean; match: { fileName: string } };
    expect(second).toMatchObject({ status: 'match', notify: false });
    expect(second.match.fileName).not.toBe(first.match.fileName);
    expect(store.events.filter((e) => e.type === 'notification_shown')).toHaveLength(1);
  });

  it('lists Drive folders for the picker, only for the caller\'s own accounts', async () => {
    const { c, session } = await setup([]);
    expect(await (await handle(req('GET', '/drive/folders?account=me', undefined, session), c)).json()).toEqual({ folders: [{ id: 'folder-1', name: 'F', parents: [] }] });
    expect((await handle(req('GET', '/drive/folders?account=someone', undefined, session), c)).status).toBe(404);
  });

  it('DELETE /me removes settings and notification history too', async () => {
    const { store, c, session } = await setup([verdicts(0.9), confirm(0.9)]);
    await handle(req('POST', '/settings', { quietMode: false, excludedFolderIds: ['folder-1'] }, session), c);
    await handle(req('POST', '/check', { docId: DOC }, session), c);
    expect(store.matches).toHaveLength(1);
    await handle(req('DELETE', '/me', undefined, session), c);
    expect(store.settings.size).toBe(0);
    expect(store.matches).toHaveLength(0);
    expect(store.events).toHaveLength(0);
  });
});

describe('tokens', () => {
  it('encryption round-trips and uses a fresh IV each time', async () => {
    const key = await importTokenKey(KEY_B64);
    const a = await encryptSecret(key, 'secret');
    const b = await encryptSecret(key, 'secret');
    expect(a).not.toBe(b);
    expect(await decryptSecret(key, a)).toBe('secret');
    await expect(importTokenKey(btoa('short'))).rejects.toThrow(/32 bytes/);
  });

  it('caches access tokens until a minute before expiry', async () => {
    const store = new MemoryStore();
    const google = fakeGoogle();
    const key = await importTokenKey(KEY_B64);
    let now = 0;
    const tokens = new AccessTokens(oauth, store, key, google.f, () => now);
    await store.saveAccount({ sub: 'a', owner: 'a', email: 'a', scopes: '', needsReconnect: false, refreshTokenEnc: await encryptSecret(key, 'rt-a') });
    expect(await tokens.get('a')).toBe('at-a');
    now = 3500_000;
    await tokens.get('a');
    now = 3541_000;
    await tokens.get('a');
    expect(google.calls.filter((u) => u.endsWith('/token'))).toHaveLength(2);
  });
});
