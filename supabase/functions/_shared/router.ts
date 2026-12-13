// Request handling for the api function, kept free of Deno APIs so it can be tested in Node.
//
// Auth model: the extension signs in with Google through chrome.identity.launchWebAuthFlow (code + PKCE)
// and hands the code to POST /auth/google. The server exchanges it with the Web client's secret, keeps
// the refresh token encrypted, and returns a Compound session token. Every other route takes that
// session token. One Compound user can link several Google accounts (school, personal).
import { type Embedder } from './ai.ts';
import { encryptSecret, hashToken, newSessionToken } from './crypto.ts';
import { HttpError, getDriveFile, listDriveItems, readDriveText } from './google.ts';
import { type Budget, type Store, ingestFile, recordFailure } from './ingest.ts';
import { type AccessTokens, type OAuthConfig, type TokenStore, exchangeCode, revokeRefreshToken } from './oauth.ts';

export interface AccountRow {
  sub: string;
  owner: string;
  email: string;
  refreshTokenEnc: string;
  scopes: string;
  needsReconnect: boolean;
}

/** What the routes need from storage. SupabaseStore implements it; tests use an in-memory one. */
export interface ApiStore extends Store, TokenStore {
  ensureUser(id: string, email: string): Promise<void>;
  getUserEmail(id: string): Promise<string | null>;
  ensureDriveSource(owner: string): Promise<string>;
  pruneDocuments(owner: string, fileIds: string[], accountSub?: string): Promise<number>;
  status(owner: string): Promise<Record<string, number>>;
  deleteUser(owner: string): Promise<void>;

  createSession(owner: string, tokenHash: string): Promise<void>;
  /** Owner of a live session, or null. Also records last use. */
  sessionOwner(tokenHash: string): Promise<string | null>;
  deleteSession(tokenHash: string): Promise<void>;

  getAccount(sub: string): Promise<AccountRow | null>;
  saveAccount(row: AccountRow): Promise<void>;
  listAccounts(owner: string): Promise<AccountRow[]>;
  /** Deletes the account and every document read through it. */
  deleteAccount(owner: string, sub: string): Promise<void>;
}

export interface Context {
  store: ApiStore;
  embedder: Embedder;
  budget: Budget;
  oauth: OAuthConfig;
  tokenKey: CryptoKey;
  tokens: AccessTokens;
  fetch?: typeof fetch;
}

/** Events the extension may log (spec section 16). Anything else is refused. */
export const CLIENT_EVENTS = new Set([
  'installed', 'connected', 'account_added', 'account_removed', 'signed_out', 'paused', 'resumed', 'check_run',
  'candidate_found', 'notification_shown', 'opened', 'not_useful', 'dismissed', 'index_error',
]);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

/** "/functions/v1/api/ingest" or "/api/ingest" -> "/ingest" */
export function routePath(url: string): string {
  const path = new URL(url).pathname;
  const i = path.indexOf('/api');
  const rest = i >= 0 ? path.slice(i + 4) : path;
  return rest.replace(/\/+$/, '') || '/';
}

async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Request body must be JSON.', 'bad_request');
  }
}

const FILE_ID = /^[\w-]{10,}$/;
const ACCOUNT_ID = /^[\w-]{1,64}$/;

function bearer(req: Request): string {
  return (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
}

async function sessionOwner(req: Request, store: ApiStore): Promise<string> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'Sign in to Compound first.', 'auth');
  const owner = await store.sessionOwner(await hashToken(token));
  if (!owner) throw new HttpError(401, 'Your Compound sign-in has ended. Connect Google again.', 'auth');
  return owner;
}

async function accountsView(store: ApiStore, owner: string) {
  const rows = await store.listAccounts(owner);
  return rows.map((a) => ({ sub: a.sub, email: a.email, needsReconnect: a.needsReconnect }));
}

/** The account must belong to the caller; another user's account reads as not found. */
async function ownedAccount(store: ApiStore, owner: string, sub: unknown): Promise<AccountRow> {
  if (typeof sub !== 'string' || !ACCOUNT_ID.test(sub)) throw new HttpError(400, 'account is missing.', 'bad_request');
  const row = await store.getAccount(sub);
  if (!row || row.owner !== owner) throw new HttpError(404, 'That Google account is not linked.', 'not_found');
  return row;
}

async function signIn(req: Request, ctx: Context): Promise<Response> {
  const { store } = ctx;
  const input = await body<{ code?: unknown; codeVerifier?: unknown; redirectUri?: unknown }>(req);
  if (typeof input.code !== 'string' || typeof input.codeVerifier !== 'string' || typeof input.redirectUri !== 'string') {
    throw new HttpError(400, 'code, codeVerifier and redirectUri are required.', 'bad_request');
  }
  // With a session this adds an account to the signed-in user; without one it signs in.
  const currentOwner = bearer(req) ? await sessionOwner(req, store) : null;
  const google = await exchangeCode(ctx.oauth, { code: input.code, codeVerifier: input.codeVerifier, redirectUri: input.redirectUri }, ctx.fetch ?? fetch);

  const existing = await store.getAccount(google.sub);
  let owner: string;
  if (existing) {
    if (currentOwner && existing.owner !== currentOwner) {
      throw new HttpError(409, 'This Google account is already linked to another Compound account.', 'conflict');
    }
    owner = existing.owner;
    await store.saveAccount({
      ...existing,
      email: google.email,
      scopes: google.scopes.join(' '),
      refreshTokenEnc: google.refreshToken ? await encryptSecret(ctx.tokenKey, google.refreshToken) : existing.refreshTokenEnc,
      needsReconnect: false,
    });
    ctx.tokens.forget(google.sub);
  } else {
    if (!google.refreshToken) throw new HttpError(400, 'Google did not grant offline access. Connect again.', 'google_signin');
    owner = currentOwner ?? google.sub;
    if (!currentOwner) await store.ensureUser(owner, google.email);
    await store.saveAccount({
      sub: google.sub,
      owner,
      email: google.email,
      scopes: google.scopes.join(' '),
      refreshTokenEnc: await encryptSecret(ctx.tokenKey, google.refreshToken),
      needsReconnect: false,
    });
  }

  let session: string | undefined;
  if (!currentOwner) {
    session = newSessionToken();
    await store.createSession(owner, await hashToken(session));
  }
  const email = (await store.getUserEmail(owner)) ?? google.email;
  return json({ session, user: { id: owner, email }, account: { sub: google.sub, email: google.email }, accounts: await accountsView(store, owner) });
}

export async function handle(req: Request, ctx: Context): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    const path = routePath(req.url);
    const route = `${req.method} ${path}`;
    const { store } = ctx;
    const f = ctx.fetch ?? fetch;

    if (route === 'POST /auth/google') return await signIn(req, ctx);

    const owner = await sessionOwner(req, store);

    if (req.method === 'DELETE' && path.startsWith('/accounts/')) {
      const account = await ownedAccount(store, owner, decodeURIComponent(path.slice('/accounts/'.length)));
      await revokeRefreshToken(ctx.tokenKey, account.refreshTokenEnc, f);
      ctx.tokens.forget(account.sub);
      await store.deleteAccount(owner, account.sub);
      const remaining = await store.listAccounts(owner);
      if (!remaining.length) {
        await store.deleteUser(owner);
        return json({ deletedUser: true, accounts: [] });
      }
      return json({ deletedUser: false, accounts: await accountsView(store, owner) });
    }

    switch (route) {
      case 'GET /me':
        return json({
          user: { id: owner, email: await store.getUserEmail(owner) },
          accounts: await accountsView(store, owner),
          status: await store.status(owner),
        });

      case 'POST /auth/logout':
        await store.deleteSession(await hashToken(bearer(req)));
        return json({ ok: true });

      case 'GET /drive/files': {
        const account = await ownedAccount(store, owner, new URL(req.url).searchParams.get('account'));
        const token = await ctx.tokens.get(account.sub);
        return json(await listDriveItems(token, f));
      }

      case 'POST /ingest': {
        const input = await body<{ account?: unknown; fileId?: unknown }>(req);
        if (typeof input.fileId !== 'string' || !FILE_ID.test(input.fileId)) throw new HttpError(400, 'fileId is missing.', 'bad_request');
        const fileId = input.fileId;
        const account = await ownedAccount(store, owner, input.account);
        const token = await ctx.tokens.get(account.sub);
        const sourceId = await store.ensureDriveSource(owner);
        try {
          const result = await ingestFile(
            owner,
            sourceId,
            fileId,
            {
              store,
              embedder: ctx.embedder,
              budget: ctx.budget,
              drive: { getFile: (id) => getDriveFile(token, id, f), readText: (file) => readDriveText(token, file, f) },
            },
            account.sub,
          );
          return json(result);
        } catch (e) {
          if (e instanceof HttpError && e.code === 'drive_auth') {
            ctx.tokens.forget(account.sub);
            throw e;
          }
          const reason = await recordFailure(owner, sourceId, fileId, e, store, account.sub);
          console.error('ingest failed', { code: e instanceof HttpError ? e.code : 'internal' });
          return json({ status: 'failed', reason });
        }
      }

      case 'POST /prune': {
        const input = await body<{ account?: unknown; fileIds?: unknown }>(req);
        if (!Array.isArray(input.fileIds) || !input.fileIds.every((x) => typeof x === 'string')) throw new HttpError(400, 'fileIds must be a list.', 'bad_request');
        const accountSub = input.account === undefined ? undefined : (await ownedAccount(store, owner, input.account)).sub;
        return json({ removed: await store.pruneDocuments(owner, input.fileIds as string[], accountSub) });
      }

      case 'POST /events': {
        const { type, props } = await body<{ type?: unknown; props?: unknown }>(req);
        if (typeof type !== 'string' || !CLIENT_EVENTS.has(type)) throw new HttpError(400, 'Unknown event.', 'bad_request');
        const safeProps = props && typeof props === 'object' ? (props as Record<string, unknown>) : {};
        if (JSON.stringify(safeProps).length > 2000) throw new HttpError(400, 'Event too large.', 'bad_request');
        await store.logEvent(owner, type, safeProps);
        return json({ ok: true });
      }

      case 'DELETE /me': {
        for (const a of await store.listAccounts(owner)) {
          await revokeRefreshToken(ctx.tokenKey, a.refreshTokenEnc, f);
          ctx.tokens.forget(a.sub);
        }
        await store.deleteUser(owner); // cascades to accounts, sessions, documents, chunks, events
        return json({ deleted: true });
      }

      default:
        throw new HttpError(404, 'Not found.', 'not_found');
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ ...e.extra, error: e.code, message: e.message }, e.status);
    console.error('api error', { kind: e instanceof Error ? e.name : 'unknown' });
    return json({ error: 'internal', message: 'Something went wrong on the server.' }, 500);
  }
}
