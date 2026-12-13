// Calls to Compound's backend. Every request carries the student's Google access token, which the
// backend checks with Google. The extension holds no API keys.
import { googleFetch } from './auth';

declare const __COMPOUND_API_URL__: string;
export const API_URL: string = typeof __COMPOUND_API_URL__ === 'string' ? __COMPOUND_API_URL__ : '';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'Compound server is not configured.');
  const res = await googleFetch(`${API_URL}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) {
    let message = `Server returned ${res.status}.`;
    try {
      message = ((await res.json()) as { message?: string }).message ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export type IngestResponse =
  | { status: 'indexed' | 'unchanged' | 'empty' | 'skipped' | 'failed'; reason?: string }
  | { status: 'budget'; reason: string };

/** Best-effort trial logging. Never blocks or fails the caller. */
export function logEvent(type: string, props: Record<string, unknown> = {}): void {
  api('/events', { body: { type, props } }).catch(() => undefined);
}
