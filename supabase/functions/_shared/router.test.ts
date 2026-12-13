import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, hashToken, importTokenKey } from './crypto.ts';
import { DRIVE_READONLY } from './google.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';
import { AccessTokens, type OAuthConfig } from './oauth.ts';
import { handle, routePath, type Context } from './router.ts';

const KEY_B64 = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const oauth: OAuthConfig = { clientId: 'web-client', clientSecret: 'shh', extensionId: 'bjaglgnbdhehinkophjalcihimeofann' };
const REDIRECT = 'https://bjaglgnbdhehinkophjalcihimeofann.chromiumapp.org/';

const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const idToken = (claims: Record<string, unknown>) => `h.${b64url({ iss: 'https://accounts.google.com', aud: 'web-client', exp: 9e9, ...claims })}.sig`;

/** A fake Google: codes map to accounts; refresh tokens mint access tokens; Drive answers listing and files. */
function fakeGoogle(opts: { scope?: string; aud?: string; noRefresh?: boolean; revokedRefresh?: Set<string> } = {}) {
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
    if (url.includes('/drive/v3/files/file-aaaaaaaaaa?fields')) {
      return Response.json({ id: 'file-aaaaaaaaaa', name: 'Essay', mimeType: 'text/plain', modifiedTime: '2026-01-01T00:00:00Z' });
    }
    if (url.includes('/drive/v3/files/file-aaaaaaaaaa?alt=media')) return new Response('short text');
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

async function ctx(store = new MemoryStore(), google = fakeGoogle()): Promise<Context> {
  const tokenKey = await importTokenKey(KEY_B64);
  return {
    store,
    embedder: { model: 'fake', dimensions: 3, embed: async (t) => ({ vectors: t.map(() => [1, 2, 3]), tokens: 0, costCents: 0 }) },
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000 },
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
    expect((await handle(req('POST', '/events', { type: 'notification_shown' }, session), c)).status).toBe(200);
    expect((await handle(req('POST', '/events', { type: 'anything' }, session), c)).status).toBe(400);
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
