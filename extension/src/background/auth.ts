// Google sign-in for the service worker.
//
// chrome.identity.getAuthToken uses the OAuth client in manifest.json ("Chrome extension" type).
// Chrome caches the token and refreshes it, so we ask for it non-interactively whenever we need one.
// It signs in with the Chrome profile's account (the sync account, else the first Google web account).
//
// All Drive access will go through sources/drive.ts (milestone 2) using googleFetch() below, so the
// scope can later move from drive.readonly to drive.file without touching callers.

import { type AuthState, DEFAULT_AUTH, STORAGE_KEYS, readAuth } from '../shared/state';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

async function writeAuth(next: Omit<AuthState, 'updatedAt'>): Promise<AuthState> {
  const state = { ...next, updatedAt: Date.now() };
  await chrome.storage.local.set({ [STORAGE_KEYS.auth]: state });
  return state;
}

/** True when every scope Compound needs was granted. Chrome omits grantedScopes on some versions; treat that as granted. */
export function hasRequiredScopes(granted: string[] | undefined): boolean {
  if (!granted) return true;
  return [DRIVE_SCOPE, EMAIL_SCOPE].every((s) => granted.includes(s));
}

async function requestToken(interactive: boolean): Promise<{ token: string; grantedScopes?: string[] }> {
  try {
    const result = await chrome.identity.getAuthToken({ interactive, enableGranularPermissions: true });
    if (!result?.token) throw new AuthError('Google did not return a token.');
    return { token: result.token, grantedScopes: result.grantedScopes };
  } catch (e) {
    throw e instanceof AuthError ? e : new AuthError(e instanceof Error ? e.message : String(e));
  }
}

async function fetchUserInfo(token: string): Promise<{ sub: string; email: string }> {
  const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new AuthError(`Google user info failed (${res.status}).`);
  const body = (await res.json()) as { sub?: unknown; email?: unknown };
  if (typeof body.sub !== 'string' || typeof body.email !== 'string') throw new AuthError('Google user info was incomplete.');
  return { sub: body.sub, email: body.email };
}

/** Interactive sign-in. Only call from a user action (the Connect or Reconnect button). */
export async function connect(): Promise<AuthState> {
  const previous = await readAuth();
  await writeAuth({ ...previous, status: 'connecting', message: undefined });
  try {
    const { token, grantedScopes } = await requestToken(true);
    if (!hasRequiredScopes(grantedScopes)) {
      return writeAuth({
        status: 'missing_scope',
        message: 'Compound needs to read your Drive files. Connect again and leave Drive access ticked.',
      });
    }
    const user = await fetchUserInfo(token);
    return writeAuth({ status: 'connected', email: user.email, googleUserId: user.sub });
  } catch (e) {
    // Closing the Google window lands here too. Go back to where we were, not to an error.
    const wasConnected = previous.status === 'connected' || previous.status === 'needs_reconnect';
    return writeAuth({
      ...previous,
      status: wasConnected ? 'needs_reconnect' : 'signed_out',
      message: wasConnected ? 'Google sign-in did not finish. Try again.' : undefined,
    });
  }
}

async function markNeedsReconnect(detail?: string): Promise<void> {
  const current = await readAuth();
  if (current.status === 'signed_out') return;
  console.warn('[compound] needs reconnect:', detail);
  await writeAuth({
    ...current,
    status: 'needs_reconnect',
    message: 'Your Google sign-in has expired. Reconnect to keep Compound working.',
    detail: detail?.slice(0, 200),
  });
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A token for background work. Never shows a prompt; flips the state to needs_reconnect if one would be needed. */
export async function getToken(): Promise<string> {
  const auth = await readAuth();
  if (auth.status !== 'connected') throw new AuthError(`Not connected (${auth.status}).`);
  try {
    return (await requestToken(false)).token;
  } catch (e) {
    await markNeedsReconnect(`token: ${errorText(e)}`);
    throw e;
  }
}

/**
 * fetch() with the Google token attached. On 401 the cached token is dropped and the request retried once
 * with a fresh token; a second 401 means the grant is gone.
 */
export async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const attempt = async (token: string) =>
    fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });

  const first = await getToken();
  const res = await attempt(first);
  if (res.status !== 401) return res;

  await chrome.identity.removeCachedAuthToken({ token: first });
  const second = await getToken();
  const retry = await attempt(second);
  if (retry.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token: second });
    await markNeedsReconnect(`401 from ${new URL(url).host}`);
    throw new AuthError('Google rejected the sign-in.');
  }
  return retry;
}

/** Quiet check on startup and when the popup opens: is the saved sign-in still usable? */
export async function check(): Promise<AuthState> {
  const auth = await readAuth();
  if (auth.status !== 'connected' && auth.status !== 'needs_reconnect') return auth;
  try {
    const { token, grantedScopes } = await requestToken(false);
    if (!hasRequiredScopes(grantedScopes)) {
      return writeAuth({ ...auth, status: 'missing_scope', message: 'Compound needs to read your Drive files. Connect again and leave Drive access ticked.' });
    }
    if (auth.status === 'needs_reconnect') {
      const user = await fetchUserInfo(token);
      return writeAuth({ status: 'connected', email: user.email, googleUserId: user.sub });
    }
    return auth;
  } catch (e) {
    await markNeedsReconnect(`check: ${errorText(e)}`);
    return readAuth();
  }
}

/** Revoke Compound's access with Google and forget the account locally. */
export async function disconnect(): Promise<AuthState> {
  try {
    const { token } = await requestToken(false);
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => undefined);
    await chrome.identity.removeCachedAuthToken({ token });
  } catch {
    // No usable token: nothing to revoke with Google.
  }
  await chrome.identity.clearAllCachedAuthTokens().catch(() => undefined);
  return writeAuth(DEFAULT_AUTH);
}
