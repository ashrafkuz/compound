/**
 * Plug's own magic-link auth (see apps/web/README.md for why it isn't Supabase Auth).
 * Pure helpers (email allowlist, tokens, session JWTs) are exported for unit tests;
 * DB-backed helpers take a connection so they're testable against plug_test too.
 */
import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { env, hmac, randomToken, safeEqual, sha256 } from "@plug/core";
import type { Db } from "@plug/db";
import { authTokens } from "@plug/db/schema";

export const SESSION_COOKIE = "plug_session";
export const SESSION_DAYS = 30;
export const MAGIC_LINK_MINUTES = 15;

// ---------- email allowlist ----------

export type EmailCheck = { ok: true; email: string } | { ok: false; reason: "invalid" | "not_edu" | "domain_not_allowed" };

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/i;

export function checkEmail(
  raw: string,
  opts: { allowedDomains?: string[]; allowAnyEdu?: boolean } = {},
): EmailCheck {
  const email = raw.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, reason: "invalid" };
  const domain = email.split("@")[1]!;
  if (!/\.edu$/.test(domain)) return { ok: false, reason: "not_edu" };
  const allowAny = opts.allowAnyEdu ?? env.allowAnyEdu;
  if (allowAny) return { ok: true, email };
  const allowed = opts.allowedDomains ?? env.allowedEmailDomains;
  // Subdomains of an allowed domain count (e.g. alumni.berkeley.edu).
  const ok = allowed.some((d) => domain === d || domain.endsWith(`.${d}`));
  return ok ? { ok: true, email } : { ok: false, reason: "domain_not_allowed" };
}

export function emailCheckMessage(reason: Exclude<EmailCheck, { ok: true }>["reason"]): string {
  switch (reason) {
    case "invalid":
      return "That doesn't look like an email address.";
    case "not_edu":
      return "Use your school email (it ends in .edu). Plug is for students right now.";
    case "domain_not_allowed":
      return "Plug isn't open at your school yet. We're starting with a few campuses and adding more soon.";
  }
}

export function isAdminEmail(email: string, admins: string[] = env.adminEmails): boolean {
  return admins.includes(email.trim().toLowerCase());
}

// ---------- magic-link tokens ----------

export function newMagicToken(now = new Date()) {
  const token = randomToken(32);
  return { token, tokenHash: sha256(token), expiresAt: new Date(now.getTime() + MAGIC_LINK_MINUTES * 60_000) };
}

export function magicLinkUrl(token: string, appUrl = env.appUrl): string {
  return `${appUrl.replace(/\/$/, "")}/auth/callback?token=${encodeURIComponent(token)}`;
}

/**
 * Consume a token: single use and unexpired, atomically. Returns the token row or null.
 */
export async function consumeMagicToken(db: Db, token: string, now = new Date()) {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .update(authTokens)
    .set({ usedAt: now.toISOString() })
    .where(and(eq(authTokens.tokenHash, sha256(token)), isNull(authTokens.usedAt), gt(authTokens.expiresAt, now.toISOString())))
    .returning();
  return row ?? null;
}

/** Simple sliding-window limits for magic-link requests, counted from auth_tokens (works across instances). */
export async function magicLinkRateLimited(db: Db, email: string, ip: string, now = new Date()): Promise<boolean> {
  const local = env.environment === "local";
  const perEmail = local ? 30 : 5;
  const perIp = local ? 200 : 20;
  const since = new Date(now.getTime() - 15 * 60_000).toISOString();
  const [byEmail] = await db.select({ n: sql<number>`count(*)::int` }).from(authTokens).where(and(eq(authTokens.email, email), gt(authTokens.createdAt, since)));
  if ((byEmail?.n ?? 0) >= perEmail) return true;
  if (ip) {
    const [byIp] = await db.select({ n: sql<number>`count(*)::int` }).from(authTokens).where(and(sql`${authTokens.meta}->>'ip' = ${ip}`, gt(authTokens.createdAt, since)));
    if ((byIp?.n ?? 0) >= perIp) return true;
  }
  return false;
}

// ---------- sessions ----------

export interface SessionClaims {
  userId: string;
  email: string;
  role: "student" | "admin" | "sponsor_admin";
}

function sessionKey(secret = process.env.SESSION_SECRET): Uint8Array {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set (32+ chars)");
  return new TextEncoder().encode(secret);
}

export async function signSession(claims: SessionClaims, opts: { secret?: string; now?: Date; days?: number } = {}): Promise<string> {
  const now = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  return new SignJWT({ email: claims.email, role: claims.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuedAt(now)
    .setExpirationTime(now + (opts.days ?? SESSION_DAYS) * 86_400)
    .setIssuer("plug")
    .setAudience("plug-web")
    .sign(sessionKey(opts.secret));
}

export async function verifySession(token: string | undefined | null, opts: { secret?: string; now?: Date } = {}): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionKey(opts.secret), {
      algorithms: ["HS256"],
      issuer: "plug",
      audience: "plug-web",
      currentDate: opts.now,
    });
    if (!payload.sub || typeof payload.email !== "string") return null;
    const role = payload.role === "admin" || payload.role === "sponsor_admin" ? payload.role : "student";
    return { userId: payload.sub, email: payload.email, role };
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || env.appUrl.startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  };
}

// ---------- signed per-user tokens (calendar feed, unsubscribe) ----------

function appSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

export function signUserToken(purpose: string, userId: string, secret = appSecret()): string {
  return `${userId}.${hmac(secret, `${purpose}:${userId}`).slice(0, 32)}`;
}

export function verifyUserToken(purpose: string, token: string, secret = appSecret()): string | null {
  const [userId, sig] = token.split(".");
  if (!userId || !sig || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const expected = hmac(secret, `${purpose}:${userId}`).slice(0, 32);
  return safeEqual(sig, expected) ? userId : null;
}

export function calendarUrl(userId: string, appUrl = env.appUrl) {
  return `${appUrl.replace(/\/$/, "")}/api/calendar/${signUserToken("ics", userId)}.ics`;
}

export function unsubscribeUrl(userId: string, appUrl = env.appUrl) {
  return `${appUrl.replace(/\/$/, "")}/unsubscribe?t=${encodeURIComponent(signUserToken("unsub", userId))}`;
}

/** Only allow same-site relative redirects after login. */
export function safeNext(next: string | null | undefined, fallback = "/queue"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
