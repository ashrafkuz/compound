// Submission guard (docs/07): only the mock ATS (or localhost) may receive submissions, unless real
// submissions are explicitly enabled in production via env.allowRealSubmissions.
import { env } from "@plug/core";

export class SubmitNotAllowedError extends Error {
  constructor(public readonly url: string, reason: string) {
    super(`Submission to ${url} is not allowed: ${reason}`);
    this.name = "SubmitNotAllowedError";
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function allowedSubmitHosts(): string[] {
  const hosts = new Set(LOCAL_HOSTS);
  const mock = process.env.MOCK_ATS_URL;
  if (mock) {
    try { hosts.add(new URL(mock).hostname.toLowerCase()); } catch { /* ignore a malformed MOCK_ATS_URL */ }
  }
  return [...hosts];
}

export function isSubmitAllowed(url: string): boolean {
  try { assertSubmitAllowed(url); return true; } catch { return false; }
}

/** Throws unless `url` is on the mock ATS / localhost, or env.allowRealSubmissions is on. */
export function assertSubmitAllowed(url: string): void {
  let u: URL;
  try { u = new URL(url); } catch { throw new SubmitNotAllowedError(url, "not a valid URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new SubmitNotAllowedError(url, `protocol ${u.protocol} is not allowed`);
  if (allowedSubmitHosts().includes(u.hostname.toLowerCase())) return;
  if (env.allowRealSubmissions) return;
  throw new SubmitNotAllowedError(url, "real ATS hosts are only allowed in production with ALLOW_REAL_SUBMISSIONS=true");
}
