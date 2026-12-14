import robotsParser from "robots-parser";
import { env, LIMITS, log, sleep as realSleep } from "@plug/core";

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface PoliteFetcherOptions {
  /** Injectable for tests. Defaults to global fetch. */
  fetch?: FetchLike;
  userAgent?: string;
  minIntervalMs?: number;
  maxRetries?: number;
  respectRobots?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface FetchResult {
  url: string;
  status: number;
  ok: boolean;
  text: string;
  fromCache: boolean;
}

export class RobotsDisallowedError extends Error {
  constructor(public url: string) {
    super(`robots.txt disallows ${url}`);
  }
}

export class FetchError extends Error {
  constructor(public url: string, public status: number, message?: string) {
    super(message ?? `GET ${url} failed with ${status}`);
  }
}

interface CacheEntry { etag: string | null; lastModified: string | null; text: string; status: number }

export function defaultUserAgent() {
  const contact = env.crawlerContactEmail;
  return `PlugBot/0.1 (+${env.appUrl}${contact ? `; ${contact}` : ""})`;
}

/**
 * Polite HTTP client for every crawler and listing connector:
 * robots.txt, at most 1 request per second per host, a descriptive User-Agent with a contact email,
 * exponential backoff on 429 and 5xx (honoring Retry-After), and an in-memory ETag/Last-Modified cache.
 */
export class PoliteFetcher {
  readonly userAgent: string;
  private fetchImpl: FetchLike;
  private minIntervalMs: number;
  private maxRetries: number;
  private respectRobots: boolean;
  private sleep: (ms: number) => Promise<void>;
  private now: () => number;
  private lastAt = new Map<string, number>();
  private queues = new Map<string, Promise<unknown>>();
  private robots = new Map<string, Promise<{ isAllowed(url: string, ua?: string): boolean | undefined; getCrawlDelay(ua?: string): number | undefined } | "allow_all" | "deny_all">>();
  private cache = new Map<string, CacheEntry>();
  readonly requests: Array<{ url: string; method: string; status: number; at: number }> = [];

  constructor(opts: PoliteFetcherOptions = {}) {
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init as RequestInit) as any);
    this.userAgent = opts.userAgent ?? defaultUserAgent();
    this.minIntervalMs = opts.minIntervalMs ?? LIMITS.crawler.minMsBetweenRequestsPerDomain;
    this.maxRetries = opts.maxRetries ?? LIMITS.crawler.maxRetries;
    this.respectRobots = opts.respectRobots ?? true;
    this.sleep = opts.sleep ?? (async (ms: number) => { await realSleep(ms); });
    this.now = opts.now ?? Date.now;
  }

  /** Serialize requests per host and keep them at least minIntervalMs apart (or the robots crawl-delay). */
  private async throttled<T>(host: string, fn: () => Promise<T>, minMs = this.minIntervalMs): Promise<T> {
    const prev = this.queues.get(host) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      const last = this.lastAt.get(host);
      if (last !== undefined) {
        const wait = last + minMs - this.now();
        if (wait > 0) await this.sleep(wait);
      }
      try {
        return await fn();
      } finally {
        this.lastAt.set(host, this.now());
      }
    });
    this.queues.set(host, run);
    return run;
  }

  private async rawFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) {
    const res = await this.fetchImpl(url, { ...init, headers: { "User-Agent": this.userAgent, ...(init.headers ?? {}) } });
    this.requests.push({ url, method: init.method ?? "GET", status: res.status, at: this.now() });
    return res;
  }

  private robotsFor(u: URL) {
    const origin = u.origin;
    let p = this.robots.get(origin);
    if (!p) {
      p = this.throttled(u.host, async () => {
        try {
          const res = await this.rawFetch(`${origin}/robots.txt`, {});
          if (res.status >= 500) return "deny_all" as const; // server trouble: don't crawl now
          if (!res.ok) return "allow_all" as const; // 4xx: no robots.txt
          return robotsParser(`${origin}/robots.txt`, await res.text());
        } catch {
          return "allow_all" as const;
        }
      });
      this.robots.set(origin, p);
    }
    return p;
  }

  async allowed(url: string): Promise<boolean> {
    if (!this.respectRobots) return true;
    const r = await this.robotsFor(new URL(url));
    if (r === "allow_all") return true;
    if (r === "deny_all") return false;
    return r.isAllowed(url, this.userAgent) !== false;
  }

  /** GET (or POST for read-only search endpoints such as Workday's cxs listing). */
  async request(url: string, init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string } = {}): Promise<FetchResult> {
    const u = new URL(url);
    if (!(await this.allowed(url))) throw new RobotsDisallowedError(url);
    let crawlDelayMs = this.minIntervalMs;
    if (this.respectRobots) {
      const r = await this.robotsFor(u);
      if (typeof r === "object") {
        const d = r.getCrawlDelay(this.userAgent);
        if (d && d * 1000 > crawlDelayMs) crawlDelayMs = Math.min(d * 1000, 30_000);
      }
    }
    const method = init.method ?? "GET";
    const cacheKey = method === "GET" ? url : `${method} ${url} ${init.body ?? ""}`;
    const cached = this.cache.get(cacheKey);
    const headers: Record<string, string> = { Accept: "application/json, text/html;q=0.9, */*;q=0.5", ...(init.headers ?? {}) };
    if (cached && method === "GET") {
      if (cached.etag) headers["If-None-Match"] = cached.etag;
      if (cached.lastModified) headers["If-Modified-Since"] = cached.lastModified;
    }

    let attempt = 0;
    for (;;) {
      const res = await this.throttled(u.host, () => this.rawFetch(url, { method, headers, body: init.body }), crawlDelayMs);
      if (res.status === 304 && cached) return { url, status: 200, ok: true, text: cached.text, fromCache: true };
      if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
        attempt++;
        const ra = res.headers.get("retry-after");
        const raMs = ra ? (/^\d+$/.test(ra) ? Number(ra) * 1000 : Math.max(0, Date.parse(ra) - this.now())) : 0;
        const backoff = Math.max(raMs, 1000 * 2 ** attempt);
        log.warn("crawler backoff", { host: u.host, status: res.status, attempt, backoffMs: backoff });
        await this.sleep(Math.min(backoff, 60_000));
        continue;
      }
      const text = await res.text();
      if (res.ok) {
        const etag = res.headers.get("etag");
        const lastModified = res.headers.get("last-modified");
        if (etag || lastModified) this.cache.set(cacheKey, { etag, lastModified, text, status: res.status });
      }
      return { url, status: res.status, ok: res.ok, text, fromCache: false };
    }
  }

  async text(url: string): Promise<string> {
    const r = await this.request(url);
    if (!r.ok) throw new FetchError(url, r.status);
    return r.text;
  }

  async json<T = unknown>(url: string, init?: { method?: "GET" | "POST"; body?: unknown; headers?: Record<string, string> }): Promise<T> {
    const r = await this.request(url, {
      method: init?.method,
      headers: { ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const method = init?.method ?? "GET";
    if (!r.ok) throw new FetchError(url, r.status, `${method} ${url} failed with ${r.status}`);
    try {
      return JSON.parse(r.text) as T;
    } catch {
      throw new FetchError(url, r.status, `${method} ${url} returned invalid JSON`);
    }
  }
}

let shared: PoliteFetcher | null = null;
export function defaultFetcher(): PoliteFetcher {
  return (shared ??= new PoliteFetcher());
}
