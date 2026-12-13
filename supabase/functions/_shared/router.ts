// Request handling for the api function, kept free of Deno APIs so it can be tested in Node.
import { type Embedder } from './ai.ts';
import { HttpError, type GoogleUser, getDriveFile, readDriveText, DRIVE_READONLY } from './google.ts';
import { type Budget, type Store, ingestFile, recordFailure } from './ingest.ts';

/** What the routes need from storage. SupabaseStore implements it; tests use an in-memory one. */
export interface ApiStore extends Store {
  ensureUser(id: string, email: string): Promise<void>;
  ensureDriveSource(owner: string): Promise<string>;
  pruneDocuments(owner: string, fileIds: string[]): Promise<number>;
  status(owner: string): Promise<Record<string, number>>;
  deleteUser(owner: string): Promise<void>;
}

export interface Context {
  store: ApiStore;
  embedder: Embedder;
  budget: Budget;
  verify: (token: string) => Promise<GoogleUser>;
  fetch?: typeof fetch;
}

/** Events the extension may log (spec section 16). Anything else is refused. */
export const CLIENT_EVENTS = new Set([
  'installed', 'connected', 'paused', 'resumed', 'check_run', 'candidate_found', 'notification_shown',
  'opened', 'not_useful', 'dismissed', 'index_error',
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

export async function handle(req: Request, ctx: Context): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const user = await ctx.verify(token);
    const route = `${req.method} ${routePath(req.url)}`;
    const { store } = ctx;
    await store.ensureUser(user.sub, user.email);

    switch (route) {
      case 'GET /me':
        return json({ email: user.email, status: await store.status(user.sub) });

      case 'POST /ingest': {
        const { fileId } = await body<{ fileId?: unknown }>(req);
        if (typeof fileId !== 'string' || !/^[\w-]{10,}$/.test(fileId)) throw new HttpError(400, 'fileId is missing.', 'bad_request');
        if (!user.scopes.includes(DRIVE_READONLY)) throw new HttpError(403, 'Drive access was not granted.', 'scope');
        const sourceId = await store.ensureDriveSource(user.sub);
        const f = ctx.fetch ?? fetch;
        try {
          const result = await ingestFile(user.sub, sourceId, fileId, {
            store,
            embedder: ctx.embedder,
            budget: ctx.budget,
            drive: { getFile: (id) => getDriveFile(token, id, f), readText: (file) => readDriveText(token, file, f) },
          });
          return json(result);
        } catch (e) {
          if (e instanceof HttpError && e.code === 'auth') throw e;
          const reason = await recordFailure(user.sub, sourceId, fileId, e, store);
          console.error('ingest failed', { code: e instanceof HttpError ? e.code : 'internal' });
          return json({ status: 'failed', reason });
        }
      }

      case 'POST /prune': {
        const { fileIds } = await body<{ fileIds?: unknown }>(req);
        if (!Array.isArray(fileIds) || !fileIds.every((x) => typeof x === 'string')) throw new HttpError(400, 'fileIds must be a list.', 'bad_request');
        return json({ removed: await store.pruneDocuments(user.sub, fileIds as string[]) });
      }

      case 'POST /events': {
        const { type, props } = await body<{ type?: unknown; props?: unknown }>(req);
        if (typeof type !== 'string' || !CLIENT_EVENTS.has(type)) throw new HttpError(400, 'Unknown event.', 'bad_request');
        const safeProps = props && typeof props === 'object' ? (props as Record<string, unknown>) : {};
        if (JSON.stringify(safeProps).length > 2000) throw new HttpError(400, 'Event too large.', 'bad_request');
        await store.logEvent(user.sub, type, safeProps);
        return json({ ok: true });
      }

      case 'DELETE /me':
        await store.deleteUser(user.sub);
        return json({ deleted: true });

      default:
        throw new HttpError(404, 'Not found.', 'not_found');
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
    console.error('api error', { kind: e instanceof Error ? e.name : 'unknown' });
    return json({ error: 'internal', message: 'Something went wrong on the server.' }, 500);
  }
}
