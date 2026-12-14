import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FetchLike } from "../src/fetcher";
import { PoliteFetcher } from "../src/fetcher";

const here = dirname(fileURLToPath(import.meta.url));
export const fixture = (name: string) => readFileSync(join(here, "fixtures", name), "utf8");

export interface Route { status?: number; body?: string; headers?: Record<string, string> }
export type Routes = Record<string, Route | ((url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Route)>;

/** In-memory fetch: exact URL match, or a key ending in "*" as a prefix. robots.txt defaults to 404. */
export function fakeFetch(routes: Routes): FetchLike & { calls: Array<{ url: string; method: string; headers: Record<string, string> }> } {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const fn = (async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    calls.push({ url, method: init?.method ?? "GET", headers: init?.headers ?? {} });
    let r = routes[url] ?? Object.entries(routes).find(([k]) => k.endsWith("*") && url.startsWith(k.slice(0, -1)))?.[1];
    if (typeof r === "function") r = r(url, init);
    if (!r) r = { status: 404, body: "not found" };
    const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const status = r.status ?? 200;
    const body = r.body ?? "";
    return { status, ok: status >= 200 && status < 300, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, text: async () => body };
  }) as FetchLike & { calls: typeof calls };
  fn.calls = calls;
  return fn;
}

/** A fetcher with a virtual clock: sleeps advance time instantly and are recorded. */
export function testFetcher(routes: Routes, opts: { respectRobots?: boolean; minIntervalMs?: number } = {}) {
  let t = 1_000_000;
  const sleeps: number[] = [];
  const fetch = fakeFetch(routes);
  const f = new PoliteFetcher({
    fetch, now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; }, respectRobots: opts.respectRobots ?? true, minIntervalMs: opts.minIntervalMs ?? 1000,
  });
  return { f, fetch, sleeps, advance: (ms: number) => { t += ms; }, now: () => t };
}
