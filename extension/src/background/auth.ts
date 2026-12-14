// Google sign-in for the service worker.
//
// chrome.identity.launchWebAuthFlow opens Google's own sign-in window with an account chooser, so a
// student can link any Google account (school, personal), not only the Chrome profile's. We use the
// authorization-code flow with PKCE: the extension gets a one-time code and hands it to Compound's
// server, which exchanges it using the Web client's secret and keeps the refresh token. The extension
// never holds a Google token; it keeps only a Compound session token.

import { type AuthState, DEFAULT_AUTH, type LinkedAccount, type Settings, readAuth, writeAuth } from '../shared/state';
import { ApiError, api } from './api';
import { mirrorSettings } from './settings';

declare const __COMPOUND_WEB_CLIENT_ID__: string;
export const WEB_CLIENT_ID: string = typeof __COMPOUND_WEB_CLIENT_ID__ === 'string' ? __COMPOUND_WEB_CLIENT_ID__ : 'SET_ME';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const SCOPES = ['openid', 'email', DRIVE_SCOPE];
/** Asked for only when the student first builds a starting draft: create files, and edit only those Compound created. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomString(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** PKCE S256 challenge for a verifier (RFC 7636). */
export async function codeChallenge(verifier: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export function buildAuthUrl(p: { clientId: string; redirectUri: string; challenge: string; state: string; loginHint?: string; extraScopes?: string[] }): string {
  const params = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: [...SCOPES, ...(p.extraScopes ?? [])].join(' '),
    access_type: 'offline',
    // consent: Google returns a refresh token every time. select_account: the account chooser always shows,
    // except when adding a permission to one known account, where the hint picks it.
    prompt: p.extraScopes?.length && p.loginHint ? 'consent' : 'consent select_account',
    include_granted_scopes: 'true',
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: p.state,
  });
  if (p.loginHint) params.set('login_hint', p.loginHint);
  return `${AUTH_URL}?${params}`;
}

/** The code from Google's redirect, after checking the state. */
export function parseRedirect(redirectUrl: string, expectedState: string): string {
  const url = new URL(redirectUrl);
  const params = new URLSearchParams(url.search || url.hash.slice(1));
  if (params.get('state') !== expectedState) throw new AuthError('Sign-in reply did not match. Try again.');
  const error = params.get('error');
  if (error) throw new AuthError(error === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${error}).`);
  const code = params.get('code');
  if (!code) throw new AuthError('Google did not return a sign-in code.');
  return code;
}

interface SignInReply {
  session?: string;
  user: { id: string; email: string };
  account: LinkedAccount;
  accounts: LinkedAccount[];
}

/** Opens Google's window and sends the code to the server. `session` adds the account to that user. */
async function googleSignIn(session: string | null, loginHint?: string, extraScopes?: string[]): Promise<SignInReply> {
  if (!WEB_CLIENT_ID || WEB_CLIENT_ID === 'SET_ME') throw new AuthError('Compound is missing its Google sign-in setup (web client ID).');
  const verifier = randomString(48);
  const state = randomString(16);
  const redirectUri = chrome.identity.getRedirectURL();
  const url = buildAuthUrl({ clientId: WEB_CLIENT_ID, redirectUri, challenge: await codeChallenge(verifier), state, loginHint, extraScopes });
  let redirect: string | undefined;
  try {
    redirect = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  } catch (e) {
    // Closing the window lands here.
    throw new AuthError(e instanceof Error && /did not approve|closed|cancel/i.test(e.message) ? 'Google sign-in was cancelled.' : 'Google sign-in did not finish.');
  }
  if (!redirect) throw new AuthError('Google sign-in did not finish.');
  const code = parseRedirect(redirect, state);
  return api<SignInReply>('/auth/google', { body: { code, codeVerifier: verifier, redirectUri }, session });
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cancelled = (e: unknown) => e instanceof AuthError && /cancelled/.test(e.message);

/** Sign in (or sign back in). Only call from a user action. */
export async function connect(): Promise<AuthState> {
  const previous = await readAuth();
  await writeAuth({ ...previous, status: 'connecting', message: undefined, detail: undefined });
  try {
    const reply = await googleSignIn(null);
    if (!reply.session) throw new AuthError('Compound did not start a session.');
    return writeAuth({ status: 'connected', session: reply.session, email: reply.user.email, accounts: reply.accounts });
  } catch (e) {
    const back = previous.status === 'connecting' ? DEFAULT_AUTH : previous;
    return writeAuth({ ...back, message: cancelled(e) ? back.message : errorText(e), detail: e instanceof ApiError ? e.code : undefined });
  }
}

/** Link another Google account to the signed-in user, or refresh one that needs reconnecting. */
export async function addAccount(loginHint?: string): Promise<AuthState> {
  const auth = await readAuth();
  if (auth.status !== 'connected' || !auth.session) return connect();
  try {
    const reply = await googleSignIn(auth.session, loginHint);
    return writeAuth({ ...auth, accounts: reply.accounts, message: undefined, detail: undefined });
  } catch (e) {
    const now = await readAuth();
    return writeAuth({ ...now, message: cancelled(e) ? undefined : errorText(e) });
  }
}

/**
 * Incremental consent for the starting draft: asks `account` for drive.file on top of what it granted
 * (include_granted_scopes). The server stores the new grant. Throws a readable AuthError on failure.
 */
export async function grantDraftAccess(account: string, email?: string): Promise<void> {
  const auth = await readAuth();
  if (auth.status !== 'connected' || !auth.session) throw new AuthError('connect google first.');
  const hint = email ?? auth.accounts.find((a) => a.sub === account)?.email;
  let reply: SignInReply;
  try {
    reply = await googleSignIn(auth.session, hint, [DRIVE_FILE_SCOPE]);
  } catch (e) {
    if (cancelled(e)) throw new AuthError('google permission was cancelled, so no draft was made.');
    throw e instanceof Error ? new AuthError(e.message) : new AuthError(String(e));
  }
  await writeAuth({ ...(await readAuth()), accounts: reply.accounts });
  if (reply.account.sub !== account) {
    throw new AuthError(`that was ${reply.account.email}. choose ${hint ?? 'the same account'} to make the draft there.`);
  }
}

/** Unlink one account. Its documents are deleted on the server. Removing the last one deletes the user. */
export async function removeAccount(sub: string): Promise<AuthState> {
  const reply = await api<{ deletedUser: boolean; accounts: LinkedAccount[] }>(`/accounts/${encodeURIComponent(sub)}`, { method: 'DELETE' });
  if (reply.deletedUser) return writeAuth(DEFAULT_AUTH);
  return writeAuth({ ...(await readAuth()), accounts: reply.accounts });
}

/** Ends this browser's session. Linked accounts and indexed files stay; signing in again restores them. */
export async function signOut(): Promise<AuthState> {
  await api('/auth/logout', { body: {} }).catch(() => undefined);
  return writeAuth(DEFAULT_AUTH);
}

/** Quiet refresh of the account list when the popup opens or Chrome starts. */
export async function check(): Promise<AuthState> {
  const auth = await readAuth();
  if (auth.status !== 'connected' || !auth.session) return auth;
  try {
    const me = await api<{ user: { email: string | null }; accounts: LinkedAccount[]; settings?: Partial<Settings> }>('/me');
    await mirrorSettings(me.settings);
    return writeAuth({ ...auth, email: me.user.email ?? auth.email, accounts: me.accounts });
  } catch {
    // Offline or server trouble: keep what we have. A dead session is handled inside api().
    return readAuth();
  }
}

/** The server said Google no longer honours this account's grant. */
export async function markAccountReconnect(sub: string): Promise<void> {
  const auth = await readAuth();
  await writeAuth({ ...auth, accounts: auth.accounts.map((a) => (a.sub === sub ? { ...a, needsReconnect: true } : a)) });
}
