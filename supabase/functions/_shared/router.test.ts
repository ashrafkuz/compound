import { describe, expect, it } from 'vitest';
import { HttpError, verifyGoogleToken } from './google.ts';
import { MemoryStore } from './memoryStore.test-helper.ts';
import { handle, routePath, type Context } from './router.ts';

const user = { sub: 'user-1', email: 'a@example.com', scopes: ['https://www.googleapis.com/auth/drive.readonly'] };

function ctx(store = new MemoryStore()): Context {
  return {
    store,
    embedder: { model: 'fake', dimensions: 3, embed: async () => ({ vectors: [], tokens: 0, costCents: 0 }) },
    budget: { userMonthlyCents: 100, globalMonthlyCents: 2000 },
    verify: async (t) => {
      if (t !== 'good') throw new HttpError(401, 'bad', 'auth');
      return user;
    },
  };
}

const req = (method: string, path: string, body?: unknown, token = 'good') =>
  new Request(`https://x.supabase.co/functions/v1/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('router', () => {
  it('maps function URLs to routes', () => {
    expect(routePath('https://x.supabase.co/functions/v1/api/ingest')).toBe('/ingest');
    expect(routePath('https://x.supabase.co/functions/v1/api')).toBe('/');
  });

  it('refuses requests without a valid Google token', async () => {
    const r = await handle(req('GET', '/me', undefined, 'nope'), ctx());
    expect(r.status).toBe(401);
  });

  it('DELETE /me removes every document, chunk and event of that user only', async () => {
    const store = new MemoryStore();
    const base = { sourceId: 's', name: 'n', mimeType: 'text/plain', link: null, modifiedAt: '2026-01-01T00:00:00Z', contentHash: 'h', wordCount: 100, permissionNote: null, status: 'indexed' as const, error: null };
    const chunk = { position: 0, charStart: 0, charEnd: 1, content: 'x', words: 1, location: null, embedding: [1, 2, 3] };
    await store.saveDocument({ ...base, owner: 'user-1', fileId: 'f1' }, [chunk]);
    await store.saveDocument({ ...base, owner: 'user-2', fileId: 'f2' }, [chunk]);
    await store.logEvent('user-1', 'indexed_file', {});
    const r = await handle(req('DELETE', '/me'), ctx(store));
    expect(r.status).toBe(200);
    expect([...store.docs.values()].map((d) => d.owner)).toEqual(['user-2']);
    expect(store.chunks.map((c) => c.owner)).toEqual(['user-2']);
    expect(store.events).toHaveLength(0);
    expect(store.users.has('user-1')).toBe(false);
  });

  it('prune removes only the listed files of the caller', async () => {
    const store = new MemoryStore();
    const base = { sourceId: 's', name: 'n', mimeType: 'text/plain', link: null, modifiedAt: '2026-01-01T00:00:00Z', contentHash: 'h', wordCount: 100, permissionNote: null, status: 'indexed' as const, error: null };
    await store.saveDocument({ ...base, owner: 'user-1', fileId: 'f1' }, []);
    await store.saveDocument({ ...base, owner: 'user-1', fileId: 'f2' }, []);
    await store.saveDocument({ ...base, owner: 'user-2', fileId: 'f1' }, []);
    const r = await handle(req('POST', '/prune', { fileIds: ['f1'] }), ctx(store));
    expect(await r.json()).toEqual({ removed: 1 });
    expect(store.docs.size).toBe(2);
  });

  it('accepts only known client events', async () => {
    expect((await handle(req('POST', '/events', { type: 'notification_shown' }), ctx())).status).toBe(200);
    expect((await handle(req('POST', '/events', { type: 'anything' }), ctx())).status).toBe(400);
  });

  it('validates ingest input', async () => {
    expect((await handle(req('POST', '/ingest', { fileId: '../etc' }), ctx())).status).toBe(400);
  });
});

describe('verifyGoogleToken', () => {
  const info = (aud: string) => (async () => new Response(JSON.stringify({ aud, sub: '123', email: 'a@b.c', scope: 'openid', expires_in: 3000 }))) as unknown as typeof fetch;
  it('accepts tokens issued to Compound', async () => {
    expect((await verifyGoogleToken('t1', 'compound-client', info('compound-client'))).sub).toBe('123');
  });
  it('rejects tokens issued to another app', async () => {
    await expect(verifyGoogleToken('t2', 'compound-client', info('other-client'))).rejects.toThrow(/another app/);
  });
});
