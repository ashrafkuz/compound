// Small HTTP helpers shared by the api routes.
import { HttpError } from './google.ts';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

/** "/functions/v1/api/ingest" or "/api/ingest" -> "/ingest" */
export function routePath(url: string): string {
  const path = new URL(url).pathname;
  const i = path.indexOf('/api');
  const rest = i >= 0 ? path.slice(i + 4) : path;
  return rest.replace(/\/+$/, '') || '/';
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Request body must be JSON.', 'bad_request');
  }
}

export const FILE_ID = /^[\w-]{10,}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ACCOUNT_ID = /^[\w-]{1,64}$/;
