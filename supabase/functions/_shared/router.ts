// Request handling for the api function, kept free of Deno APIs so it can be tested in Node.
//
// Auth model: the extension signs in with Google through chrome.identity.launchWebAuthFlow (code + PKCE)
// and hands the code to POST /auth/google. The server exchanges it with the Web client's secret, keeps
// the refresh token encrypted, and returns a Compound session token. Every other route takes that
// session token. One Compound user can link several Google accounts (school, personal).
import { type Embedder } from './ai.ts';
import type { Chat } from './chat.ts';
import { type CheckStore, checkBudget, decideNewText, findMatch, matchQuery } from './check.ts';
import { encryptSecret, hashToken, newSessionToken } from './crypto.ts';
import { ACCOUNT_ID, CORS, FILE_ID, UUID, body, json, routePath } from './http.ts';
export { routePath };
import { type DriveFile, HttpError, getDriveFile, listDriveFolders, listDriveItems, readDriveText } from './google.ts';
import { readOpenDoc } from './openDoc.ts';
import { normalizeText } from './text.ts';
import { handleProjectRoute } from './projectRoutes.ts';
import { type ProjectStore, detectBrief, nearestRequirement } from './projects.ts';
import { type Budget, type Store, ingestFile, recordFailure } from './ingest.ts';
import { type NotifyStore, mergeSettings, maybeNotify } from './notify.ts';
import { type AccessTokens, type OAuthConfig, type TokenStore, exchangeCode, revokeRefreshToken } from './oauth.ts';
import type { DraftStore } from './draft.ts';

export interface AccountRow {
  sub: string;
  owner: string;
  email: string;
  refreshTokenEnc: string;
  scopes: string;
  needsReconnect: boolean;
}

/** What the routes need from storage. SupabaseStore implements it; tests use an in-memory one. */
export interface ApiStore extends Store, TokenStore, CheckStore, NotifyStore, ProjectStore, DraftStore {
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
  /**
   * Returns false when the match is not the caller's. A match marked not_useful keeps that status,
   * so the student's verdict keeps lowering that file.
   */
  setMatchStatus(owner: string, id: string, status: MatchStatus): Promise<boolean>;
}

export type MatchStatus = 'shown' | 'not_useful' | 'dismissed' | 'opened';
/**
 * What the extension may report about a match (milestone 6). 'shown' is not here: the server marks a
 * match shown when it decides to send the card, so a card is counted once whatever the extension does.
 */
const CLIENT_MATCH_STATUS: Record<string, { status: MatchStatus; event: string }> = {
  opened: { status: 'opened', event: 'opened' },
  not_useful: { status: 'not_useful', event: 'not_useful' },
  dismissed: { status: 'dismissed', event: 'dismissed' },
};

export interface Context {
  store: ApiStore;
  embedder: Embedder;
  budget: Budget & { userDailyChecks: number; userDailyProjects: number; userDailyDrafts?: number };
  chat: Chat;
  oauth: OAuthConfig;
  tokenKey: CryptoKey;
  tokens: AccessTokens;
  fetch?: typeof fetch;
}

/**
 * Events the extension may log (spec section 16). Anything else is refused. Events the server records
 * itself (check_run, candidate_found, notification_shown, opened, not_useful, dismissed, paused,
 * indexed_file) are not accepted from the extension, so none is counted twice.
 */
export const CLIENT_EVENTS = new Set([
  'installed', 'connected', 'account_added', 'account_removed', 'signed_out', 'index_error', 'card_failed', 'first_run_viewed',
]);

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

/**
 * Milestone 3: POST /check {docId}. Decides whether enough was written, then runs matching (milestone 4).
 * Phase 2: a doc not linked to a project is classified once as a brief or not (milestone 11); a brief
 * is not matched against past work. A doc linked to a project is matched to the requirement the new
 * text is about, and an approved recommendation for that requirement is preferred (milestone 18).
 */
async function checkDoc(req: Request, ctx: Context, owner: string): Promise<Response> {
  const { store } = ctx;
  const input = await body<{ docId?: unknown; manual?: unknown }>(req);
  if (typeof input.docId !== 'string' || !FILE_ID.test(input.docId)) throw new HttpError(400, 'docId is missing.', 'bad_request');
  const docId = input.docId;

  const settings = await store.getSettings(owner);
  if (settings.paused) return json({ status: 'paused' });

  const previous = await store.getSnapshot(owner, docId);
  const doc = await readOpenDoc(ctx, owner, docId, previous?.accountSub ?? undefined);
  if (!doc) return json({ status: 'not_readable' });

  const deps = { store, embedder: ctx.embedder, chat: ctx.chat, budget: ctx.budget };
  const link = await store.getDocLink(owner, docId);
  if (!link) {
    const brief = await detectBrief(owner, { docId, title: doc.file.name, text: doc.text }, deps);
    if (brief.isBrief) return json({ status: 'brief', brief: { offer: brief.offer, title: brief.title } });
  }

  const decision = await decideNewText(doc.text, previous, doc.account, input.manual === true);
  if (!decision.run) {
    if (decision.saveSnapshot) await store.saveSnapshot(owner, docId, decision.saveSnapshot);
    return json({ status: 'too_little', added: decision.added });
  }

  const over = await checkBudget(owner, deps, new Date());
  if (over) return json({ status: 'budget', reason: over }); // baseline kept, so the text is checked once allowed

  // Save the baseline before matching: a failed or empty check should not re-run on the same text.
  await store.saveSnapshot(owner, docId, decision.snapshot);

  let pre: { vector: number[]; costCents: number } | undefined;
  let project: { projectId: string; requirementId: string | null } | undefined;
  if (link) {
    const embedded = await ctx.embedder.embed([matchQuery(doc.file.name, decision.newText)], 'query');
    const vector = embedded.vectors[0];
    if (vector) {
      pre = { vector, costCents: embedded.costCents };
      const near = nearestRequirement(vector, await store.listRequirements(owner, link.projectId));
      const requirementId = near?.id ?? link.currentRequirementId;
      if (near && near.id !== link.currentRequirementId) await store.setCurrentRequirement(owner, docId, near.id);
      project = { projectId: link.projectId, requirementId };
      const approved = requirementId ? (await store.listRecommendations(owner, link.projectId)).find((r) => r.requirementId === requirementId && r.approvalStatus === 'accepted' && r.source) : undefined;
      if (approved) {
        // The student already chose past work for this requirement: point at it, find nothing new.
        await store.logEvent(owner, 'check_run', { outcome: 'approved', candidates: 0 }, embedded.costCents);
        return json({ status: 'approved', project, recommendationId: approved.id });
      }
    }
  }

  const outcome = await findMatch(owner, { fileId: docId, title: doc.file.name, newText: decision.newText, text: doc.text }, deps, pre);
  if (outcome.status !== 'match') return json({ ...outcome, project });
  // Milestone 6: the match is stored and listed in the side panel either way; the card is rarer.
  const card = await maybeNotify(store, owner, outcome.match, settings, new Date());
  return json({ ...outcome, notify: card.show, project });
}

/** A page's key: "page_" and 40 hex characters of a hash of its address (made in the extension). */
export const PAGE_KEY = /^page_[0-9a-f]{40}$/;
/** Most page text accepted. The extension caps at 60,000 characters; anything longer is cut. */
export const MAX_PAGE_TEXT = 60_000;

export interface PageInput {
  pageKey: string;
  title: string;
  text: string;
  manual: boolean;
  briefHint: boolean;
}

/** Validates POST /check-page. The page address is accepted but never stored or logged. */
export function parsePageInput(input: Record<string, unknown>): PageInput {
  const bad = (m: string) => new HttpError(400, m, 'bad_request');
  if (typeof input.pageKey !== 'string' || !PAGE_KEY.test(input.pageKey)) throw bad('pageKey is missing.');
  if (input.url !== undefined) {
    if (typeof input.url !== 'string' || input.url.length > 500 || !input.url.startsWith('https://')) throw bad('url must be an https address.');
  }
  if (typeof input.text !== 'string') throw bad('text is missing.');
  const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return { pageKey: input.pageKey, title: title || 'this page', text: input.text.slice(0, MAX_PAGE_TEXT), manual: input.manual === true, briefHint: input.briefHint === true };
}

/**
 * POST /check-page {pageKey, url, title, text, manual?, briefHint?}: the same check as /check for a page
 * the student has open on another site (Canvas, Word on the web, Notion, Overleaf, a site they added).
 * The extension sends the page's visible text; it is untrusted, held for this request only, and never
 * logged. Snapshots keep paragraph hashes under the page key. A Canvas assignment (briefHint) may be a
 * brief, which is offered as a project instead of being matched.
 */
async function checkPage(req: Request, ctx: Context, owner: string): Promise<Response> {
  const { store } = ctx;
  const page = parsePageInput(await body<Record<string, unknown>>(req));
  const settings = await store.getSettings(owner);
  if (settings.paused) return json({ status: 'paused' });

  const deps = { store, embedder: ctx.embedder, chat: ctx.chat, budget: ctx.budget };
  const text = normalizeText(page.text);
  if (page.briefHint) {
    const brief = await detectBrief(owner, { docId: page.pageKey, title: page.title, text }, deps);
    if (brief.isBrief) return json({ status: 'brief', brief: { offer: brief.offer, title: brief.title } });
  }

  const previous = await store.getSnapshot(owner, page.pageKey);
  const decision = await decideNewText(text, previous, null, page.manual);
  if (!decision.run) {
    if (decision.saveSnapshot) await store.saveSnapshot(owner, page.pageKey, decision.saveSnapshot);
    return json({ status: 'too_little', added: decision.added });
  }
  const over = await checkBudget(owner, deps, new Date());
  if (over) return json({ status: 'budget', reason: over });
  await store.saveSnapshot(owner, page.pageKey, decision.snapshot);

  const outcome = await findMatch(owner, { fileId: page.pageKey, title: page.title, newText: decision.newText, text }, deps);
  if (outcome.status !== 'match') return json(outcome);
  const card = await maybeNotify(store, owner, outcome.match, settings, new Date());
  return json({ ...outcome, notify: card.show });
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

    const projectResponse = await handleProjectRoute(req, ctx, owner, path);
    if (projectResponse) return projectResponse;

    switch (route) {
      case 'GET /me':
        return json({
          user: { id: owner, email: await store.getUserEmail(owner) },
          accounts: await accountsView(store, owner),
          status: await store.status(owner),
          settings: await store.getSettings(owner),
        });

      case 'GET /settings':
        return json({ settings: await store.getSettings(owner) });

      case 'POST /settings': {
        const current = await store.getSettings(owner);
        const next = mergeSettings(current, await body<unknown>(req));
        if (typeof next === 'string') throw new HttpError(400, next, 'bad_request');
        await store.saveSettings(owner, next);
        if (next.paused !== current.paused) await store.logEvent(owner, next.paused ? 'paused' : 'resumed', {});
        if (next.quietMode !== current.quietMode || next.excludedFolderIds.join() !== current.excludedFolderIds.join()) {
          await store.logEvent(owner, 'settings_changed', { quietMode: next.quietMode, excludedFolders: next.excludedFolderIds.length });
        }
        return json({ settings: next });
      }

      case 'GET /drive/folders': {
        // Folder names and IDs only, for the excluded-folders picker. Never file contents.
        const account = await ownedAccount(store, owner, new URL(req.url).searchParams.get('account'));
        const token = await ctx.tokens.get(account.sub);
        return json({ folders: await listDriveFolders(token, f) });
      }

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

      case 'POST /check':
        return await checkDoc(req, ctx, owner);

      case 'POST /check-page':
        return await checkPage(req, ctx, owner);

      case 'GET /matches': {
        const docId = new URL(req.url).searchParams.get('docId') ?? '';
        if (!FILE_ID.test(docId)) throw new HttpError(400, 'docId is missing.', 'bad_request');
        return json({ matches: await store.listMatches(owner, docId, 10) });
      }

      case 'POST /matches/status': {
        const input = await body<{ id?: unknown; status?: unknown }>(req);
        if (typeof input.id !== 'string' || !UUID.test(input.id)) throw new HttpError(400, 'id is missing.', 'bad_request');
        const change = typeof input.status === 'string' ? CLIENT_MATCH_STATUS[input.status] : undefined;
        if (!change || !Object.prototype.hasOwnProperty.call(CLIENT_MATCH_STATUS, input.status as string)) throw new HttpError(400, 'Unknown status.', 'bad_request');
        if (!(await store.setMatchStatus(owner, input.id, change.status))) throw new HttpError(404, 'Not found.', 'not_found');
        await store.logEvent(owner, change.event, { match: input.id });
        return json({ ok: true });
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
        await store.deleteUser(owner); // cascades to accounts, sessions, documents, chunks, snapshots, matches, projects and everything under them, events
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
