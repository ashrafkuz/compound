// Browser sessions: Browserbase when BROWSERBASE_API_KEY + BROWSERBASE_PROJECT_ID are set, else local Chromium.
// Hard rules (docs/07): no stealth plugins, no fingerprint spoofing, no CAPTCHA solving. Plain Playwright only.
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export interface BrowserSession { page: import("playwright").Page; close(): Promise<void>; recordingUrl?: string | null; provider?: "local" | "browserbase"; sessionId?: string | null }

export interface OpenBrowserSessionOptions {
  provider?: "local" | "browserbase";
  /** Reuse an already-launched local browser (tests); the session gets its own context and closes only that. */
  browser?: Browser;
  /** Inject fetch for the Browserbase REST call (tests). */
  fetchImpl?: typeof fetch;
}

const BB_API = "https://api.browserbase.com/v1";

export function browserbaseConfigured(): boolean {
  return !!(process.env.BROWSERBASE_API_KEY && process.env.BROWSERBASE_PROJECT_ID);
}

async function newContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: false });
}

export async function openBrowserSession(opts: OpenBrowserSessionOptions = {}): Promise<BrowserSession> {
  const provider = opts.provider ?? (browserbaseConfigured() && !opts.browser ? "browserbase" : "local");
  if (provider === "browserbase") return openBrowserbase(opts.fetchImpl ?? fetch);

  if (opts.browser) {
    const ctx = await newContext(opts.browser);
    const page = await ctx.newPage();
    return { page, provider: "local", recordingUrl: null, close: () => ctx.close() };
  }
  const browser = await chromium.launch();
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  return { page, provider: "local", recordingUrl: null, close: () => browser.close() };
}

interface BrowserbaseSession { id: string; connectUrl: string }

/**
 * Create a Browserbase session (POST /v1/sessions with X-BB-API-Key and { projectId }) and connect over CDP.
 * Recording is on by default in Browserbase; the replay lives at browserbase.com/sessions/<id>.
 */
async function openBrowserbase(fetchImpl: typeof fetch): Promise<BrowserSession> {
  const apiKey = process.env.BROWSERBASE_API_KEY;
  const projectId = process.env.BROWSERBASE_PROJECT_ID;
  if (!apiKey || !projectId) throw new Error("Browserbase needs BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID");
  const res = await fetchImpl(`${BB_API}/sessions`, {
    method: "POST",
    headers: { "X-BB-API-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ projectId }),
  });
  if (!res.ok) throw new Error(`Browserbase session create failed: ${res.status} ${await res.text().catch(() => "")}`);
  const s = (await res.json()) as BrowserbaseSession;
  const browser = await chromium.connectOverCDP(s.connectUrl);
  const ctx = browser.contexts()[0] ?? (await browser.newContext());
  const page: Page = ctx.pages()[0] ?? (await ctx.newPage());
  return {
    page,
    provider: "browserbase",
    sessionId: s.id,
    recordingUrl: `https://www.browserbase.com/sessions/${s.id}`,
    close: async () => {
      await browser.close().catch(() => {});
      // Ask Browserbase to release the session right away instead of waiting for the timeout.
      await fetchImpl(`${BB_API}/sessions/${s.id}`, {
        method: "POST",
        headers: { "X-BB-API-Key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, status: "REQUEST_RELEASE" }),
      }).catch(() => {});
    },
  };
}
