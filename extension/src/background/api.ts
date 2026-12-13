// Calls to Compound's backend. Requests carry the Compound session token from sign-in; Google tokens
// and every API key stay on the server.
import { readAuth, writeAuth } from '../shared/state';

declare const __COMPOUND_API_URL__: string;
export const API_URL: string = typeof __COMPOUND_API_URL__ === 'string' ? __COMPOUND_API_URL__ : '';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'error', public account?: string) {
    super(message);
  }
}

/** The Compound session is gone (signed out elsewhere, or the user was deleted). */
export class SessionError extends ApiError {}

export async function api<T>(path: string, init: { method?: string; body?: unknown; session?: string | null } = {}): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'Compound server is not configured.');
  const session = init.session === undefined ? (await readAuth()).session : init.session;
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.ok) return (await res.json()) as T;

  let err: { error?: string; message?: string; account?: string } = {};
  try {
    err = (await res.json()) as typeof err;
  } catch {
    /* not JSON */
  }
  const message = err.message ?? `Server returned ${res.status}.`;
  if (res.status === 401 && err.error === 'auth' && session) {
    const auth = await readAuth();
    if (auth.session === session) {
      await writeAuth({ ...auth, status: 'needs_reconnect', session: undefined, message: 'Your Compound sign-in has ended. Connect Google again.', detail: `${path}: ${message}` });
    }
    throw new SessionError(401, message, 'auth');
  }
  throw new ApiError(res.status, message, err.error ?? 'error', err.account);
}

export type IngestResponse =
  | { status: 'indexed' | 'unchanged' | 'empty' | 'skipped' | 'failed'; reason?: string }
  | { status: 'budget'; reason: string };

/** Best-effort trial logging. Never blocks or fails the caller. */
export function logEvent(type: string, props: Record<string, unknown> = {}): void {
  api('/events', { body: { type, props } }).catch(() => undefined);
}
