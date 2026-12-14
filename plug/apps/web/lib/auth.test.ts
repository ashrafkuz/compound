import { describe, expect, it } from "vitest";
import { sha256 } from "@plug/core";
import { checkEmail, emailCheckMessage, isAdminEmail, newMagicToken, safeNext, signSession, signUserToken, verifySession, verifyUserToken } from "./auth";

const SECRET = "test-session-secret-0123456789-abcdefghij";
const OTHER = "another-session-secret-0123456789-zyxwvu";
const UID = "8a1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

describe("email allowlist", () => {
  const opts = { allowedDomains: ["berkeley.edu"], allowAnyEdu: false };
  it("accepts allowlisted .edu and its subdomains, normalized", () => {
    expect(checkEmail("  Maya.T@Berkeley.EDU ", opts)).toEqual({ ok: true, email: "maya.t@berkeley.edu" });
    expect(checkEmail("x@alumni.berkeley.edu", opts).ok).toBe(true);
  });
  it("rejects non-.edu, lookalikes, and other schools", () => {
    expect(checkEmail("x@gmail.com", opts)).toEqual({ ok: false, reason: "not_edu" });
    expect(checkEmail("x@berkeley.edu.evil.com", opts)).toEqual({ ok: false, reason: "not_edu" });
    expect(checkEmail("x@notberkeley.edu", opts)).toEqual({ ok: false, reason: "domain_not_allowed" });
    expect(checkEmail("x@stanford.edu", opts)).toEqual({ ok: false, reason: "domain_not_allowed" });
    expect(checkEmail("not an email", opts)).toEqual({ ok: false, reason: "invalid" });
  });
  it("allows any .edu when the flag is on", () => {
    expect(checkEmail("x@stanford.edu", { allowedDomains: [], allowAnyEdu: true }).ok).toBe(true);
    expect(checkEmail("x@gmail.com", { allowedDomains: [], allowAnyEdu: true }).ok).toBe(false);
  });
  it("has plain-English messages with no em dashes", () => {
    for (const r of ["invalid", "not_edu", "domain_not_allowed"] as const) expect(emailCheckMessage(r)).not.toMatch(/\u2014/);
  });
  it("matches admin emails case-insensitively", () => {
    expect(isAdminEmail("Admin.Synthetic@berkeley.edu", ["admin.synthetic@berkeley.edu"])).toBe(true);
    expect(isAdminEmail("someone@berkeley.edu", ["admin.synthetic@berkeley.edu"])).toBe(false);
  });
});

describe("magic-link tokens", () => {
  it("stores only a sha256 hash and expires in 15 minutes", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const t = newMagicToken(now);
    expect(t.token.length).toBeGreaterThanOrEqual(32);
    expect(t.tokenHash).toBe(sha256(t.token));
    expect(t.tokenHash).not.toContain(t.token);
    expect(t.expiresAt.getTime() - now.getTime()).toBe(15 * 60_000);
    expect(newMagicToken(now).token).not.toBe(t.token);
  });
});

describe("session JWT", () => {
  const claims = { userId: UID, email: "maya@berkeley.edu", role: "student" as const };
  it("round-trips", async () => {
    const jwt = await signSession(claims, { secret: SECRET });
    expect(await verifySession(jwt, { secret: SECRET })).toEqual(claims);
  });
  it("rejects a wrong secret, tampering, expiry, and junk", async () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const jwt = await signSession(claims, { secret: SECRET, now });
    expect(await verifySession(jwt, { secret: OTHER, now })).toBeNull();
    const [h, p, s] = jwt.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p!, "base64url").toString()), role: "admin" })).toString("base64url");
    expect(await verifySession(`${h}.${forged}.${s}`, { secret: SECRET, now })).toBeNull();
    expect(await verifySession(jwt, { secret: SECRET, now: new Date(now.getTime() + 31 * 86_400_000) })).toBeNull();
    expect(await verifySession(jwt, { secret: SECRET, now: new Date(now.getTime() + 29 * 86_400_000) })).not.toBeNull();
    expect(await verifySession("nope", { secret: SECRET })).toBeNull();
    expect(await verifySession(undefined, { secret: SECRET })).toBeNull();
  });
  it("refuses a short secret", async () => {
    await expect(signSession(claims, { secret: "short" })).rejects.toThrow();
  });
});

describe("signed per-user tokens", () => {
  it("verifies only for the same purpose and secret", () => {
    const t = signUserToken("ics", UID, SECRET);
    expect(verifyUserToken("ics", t, SECRET)).toBe(UID);
    expect(verifyUserToken("unsub", t, SECRET)).toBeNull();
    expect(verifyUserToken("ics", t, OTHER)).toBeNull();
    expect(verifyUserToken("ics", t.replace(/.$/, (c) => (c === "0" ? "1" : "0")), SECRET)).toBeNull();
    expect(verifyUserToken("ics", "garbage", SECRET)).toBeNull();
  });
});

describe("safeNext", () => {
  it("only allows same-site relative paths", () => {
    expect(safeNext("/feed")).toBe("/feed");
    expect(safeNext("//evil.com")).toBe("/queue");
    expect(safeNext("/\\evil.com")).toBe("/queue");
    expect(safeNext("https://evil.com")).toBe("/queue");
    expect(safeNext(undefined, "/onboarding/1")).toBe("/onboarding/1");
  });
});
