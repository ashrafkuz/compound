import { describe, expect, it } from "vitest";
import { RobotsDisallowedError, defaultUserAgent } from "../src/fetcher";
import { testFetcher } from "./helpers";

describe("PoliteFetcher", () => {
  it("identifies itself with the site URL, plus a contact email only when one is configured", async () => {
    const prev = process.env.CRAWLER_CONTACT_EMAIL;
    try {
      delete process.env.CRAWLER_CONTACT_EMAIL;
      expect(defaultUserAgent()).toMatch(/^PlugBot\/0\.1 \(\+http[^;]+\)$/);
      process.env.CRAWLER_CONTACT_EMAIL = "ops@example.edu";
      expect(defaultUserAgent()).toMatch(/^PlugBot\/0\.1 \(\+http.+; ops@example\.edu\)$/);
    } finally {
      if (prev === undefined) delete process.env.CRAWLER_CONTACT_EMAIL; else process.env.CRAWLER_CONTACT_EMAIL = prev;
    }
    const { f, fetch } = testFetcher({ "https://a.example/x": { body: "ok" } });
    await f.text("https://a.example/x");
    expect(f.userAgent).toMatch(/^PlugBot\/0\.1 \(\+http/);
    expect(fetch.calls.every((c) => c.headers["User-Agent"] === f.userAgent)).toBe(true);
  });

  it("respects robots.txt", async () => {
    const { f } = testFetcher({
      "https://b.example/robots.txt": { body: "User-agent: *\nDisallow: /private\n" },
      "https://b.example/public": { body: "hi" },
      "https://b.example/private/page": { body: "secret" },
    });
    expect(await f.text("https://b.example/public")).toBe("hi");
    await expect(f.text("https://b.example/private/page")).rejects.toBeInstanceOf(RobotsDisallowedError);
  });

  it("honors a PlugBot-specific disallow and treats 5xx robots as deny", async () => {
    const { f } = testFetcher({
      "https://c.example/robots.txt": { body: "User-agent: PlugBot\nDisallow: /\n" },
      "https://c.example/x": { body: "x" },
      "https://d.example/robots.txt": { status: 503 },
      "https://d.example/x": { body: "x" },
    });
    expect(await f.allowed("https://c.example/x")).toBe(false);
    expect(await f.allowed("https://d.example/x")).toBe(false);
  });

  it("keeps at least 1 second between requests to the same host", async () => {
    const { f, fetch, sleeps } = testFetcher({ "https://e.example/*": { body: "{}" }, "https://other.example/*": { body: "{}" } });
    await f.text("https://e.example/1");
    await f.text("https://e.example/2");
    await f.text("https://e.example/3");
    await f.text("https://other.example/1");
    const eCalls = fetch.calls.filter((c) => c.url.startsWith("https://e.example/") && !c.url.endsWith("robots.txt"));
    expect(eCalls).toHaveLength(3);
    const times = f.requests.filter((r) => r.url.startsWith("https://e.example/")).map((r) => r.at);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(1000);
    expect(sleeps.length).toBeGreaterThan(0);
  });

  it("backs off on 429 using Retry-After, then succeeds", async () => {
    let n = 0;
    const { f, sleeps } = testFetcher({
      "https://g.example/api": () => (++n < 3 ? { status: 429, headers: { "Retry-After": "5" } } : { body: '{"ok":true}' }),
    });
    expect(await f.json("https://g.example/api")).toEqual({ ok: true });
    expect(n).toBe(3);
    expect(sleeps.filter((s) => s >= 5000).length).toBeGreaterThanOrEqual(2);
  });

  it("gives up after max retries on 5xx", async () => {
    const { f } = testFetcher({ "https://h.example/api": { status: 502 } });
    await expect(f.json("https://h.example/api")).rejects.toThrow(/502/);
  });

  it("uses ETag and Last-Modified for conditional requests", async () => {
    const { f, fetch } = testFetcher({
      "https://i.example/feed": (_u, init) => init?.headers?.["If-None-Match"] === '"v1"' ? { status: 304 } : { body: "first", headers: { ETag: '"v1"', "Last-Modified": "Mon, 01 Dec 2026 00:00:00 GMT" } },
    });
    const a = await f.request("https://i.example/feed");
    const b = await f.request("https://i.example/feed");
    expect([a.text, a.fromCache]).toEqual(["first", false]);
    expect([b.text, b.fromCache]).toEqual(["first", true]);
    const second = fetch.calls.filter((c) => c.url === "https://i.example/feed")[1]!;
    expect(second.headers["If-Modified-Since"]).toBe("Mon, 01 Dec 2026 00:00:00 GMT");
  });
});
