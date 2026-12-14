/** Sign-up and sign-in bootstrap. Uses the service connection because the user doesn't exist (or isn't authenticated) yet. */
import { and, eq, isNull, sql } from "drizzle-orm";
import { audit, getDb, type Db } from "@plug/db";
import { authTokens, consents, preferences, referralCodes, referrals, studentProfiles, users } from "@plug/db/schema";
import { env } from "@plug/core";
import { CONSENT_VERSION } from "@plug/core/checks/autopilot";
import {
  checkEmail, consumeMagicToken, emailCheckMessage, isAdminEmail, magicLinkRateLimited, magicLinkUrl, newMagicToken, safeNext,
} from "./auth";
import type { Attribution } from "./attribution";
import { sendMagicLinkEmail } from "./integrations";

export const AGE_CONSENT_TEXT = "I'm 18 or older.";
export const TERMS_VERSION = "2026-12-14";

export type RequestResult = { ok: true } | { ok: false; error: string; field?: "email" | "age" };

export async function requestMagicLink(input: { email: string; age18: boolean; attribution: Attribution | null; next?: string | null; ip: string }, db: Db = getDb()): Promise<RequestResult> {
  const check = checkEmail(input.email);
  if (!check.ok) return { ok: false, error: emailCheckMessage(check.reason), field: "email" };
  const email = check.email;
  const [existing] = await db.select({ id: users.id, deletedAt: users.deletedAt }).from(users).where(eq(users.email, email));
  if (existing?.deletedAt) return { ok: false, error: "This account is being deleted. Try again tomorrow if you want to start fresh.", field: "email" };
  if (!existing && !input.age18) return { ok: false, error: "Plug is for students 18 and older right now. Check the box to confirm.", field: "age" };
  if (await magicLinkRateLimited(db, email, input.ip)) return { ok: false, error: "That's a lot of sign-in links. Wait a few minutes and try again.", field: "email" };

  const { token, tokenHash, expiresAt } = newMagicToken();
  const link = magicLinkUrl(token);
  const meta: Record<string, unknown> = { ip: input.ip, age18: input.age18, next: safeNext(input.next, ""), attribution: input.attribution };
  // The raw link is kept only in local dev, for the e2e helper route. Never in staging or production.
  if (env.environment === "local") meta.link = link;
  await db.insert(authTokens).values({ email, tokenHash, expiresAt: expiresAt.toISOString(), meta });
  await sendMagicLinkEmail(email, link);
  return { ok: true };
}

function handleBase(email: string) {
  return email.split("@")[0]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "student";
}

async function uniqueHandle(db: Db, email: string): Promise<string> {
  const base = handleBase(email);
  for (let i = 0; i < 20; i++) {
    const h = i === 0 ? base : `${base}-${Math.floor(1000 + Math.random() * 9000)}`;
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.handle, h));
    const [codeTaken] = await db.select({ c: referralCodes.code }).from(referralCodes).where(eq(referralCodes.code, h));
    if (!taken && !codeTaken) return h;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function schoolFromEmail(email: string): string | null {
  const domain = email.split("@")[1] ?? "";
  if (/(^|\.)berkeley\.edu$/.test(domain)) return "UC Berkeley";
  return null;
}

/** Write a referrals row for whatever attribution came in with the signup. */
export async function recordReferral(db: Db, userId: string, attr: Attribution | null) {
  if (!attr || (!attr.code && !Object.keys(attr.utm ?? {}).length)) return;
  let code = attr.code;
  let source: "creator" | "ambassador" | "friend" = attr.source ?? "creator";
  let referrerId: string | null = null;
  if (code) {
    const [rc] = await db.select().from(referralCodes).where(eq(referralCodes.code, code));
    if (rc) {
      source = rc.kind;
      referrerId = rc.ownerId ?? null;
      if (referrerId === userId) return;
    } else if (source === "creator") {
      await db.insert(referralCodes).values({ code, kind: "creator", label: code }).onConflictDoNothing();
    } else {
      code = undefined;
    }
  }
  const finalCode = code ?? `utm:${(attr.utm?.utm_source ?? "unknown").slice(0, 40)}`;
  await db.insert(referrals).values({ referrerId, code: finalCode, referredUserId: userId, source, utm: { ...(attr.utm ?? {}), ...(attr.landing ? { landing: attr.landing } : {}) } });
}

export type CompleteResult =
  | { ok: true; userId: string; email: string; role: "student" | "admin" | "sponsor_admin"; isNew: boolean; next: string }
  | { ok: false; error: string };

export async function completeMagicLink(token: string, cookieAttribution: Attribution | null, db: Db = getDb()): Promise<CompleteResult> {
  const row = await consumeMagicToken(db, token);
  if (!row) return { ok: false, error: "That link expired or was already used. Get a fresh one below." };
  const email = row.email;
  const meta = row.meta as { age18?: boolean; next?: string; attribution?: Attribution | null };
  const admin = isAdminEmail(email);

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(users).where(eq(users.email, email));
    if (existing) {
      if (existing.deletedAt) return { ok: false as const, error: "This account is being deleted." };
      let role = existing.role;
      if (admin && role !== "admin") {
        await tx.update(users).set({ role: "admin" }).where(eq(users.id, existing.id));
        role = "admin";
      }
      const [prof] = await tx.select({ done: studentProfiles.onboardingCompletedAt, step: studentProfiles.onboardingStep }).from(studentProfiles).where(eq(studentProfiles.userId, existing.id));
      const fallback = prof?.done ? "/queue" : `/onboarding/${Math.min(7, Math.max(1, (prof?.step ?? 0) + 1))}`;
      await audit(tx as unknown as Db, existing.id, "login");
      return { ok: true as const, userId: existing.id, email, role, isNew: false, next: safeNext(meta.next, fallback) };
    }
    if (!meta.age18) return { ok: false as const, error: "Plug is for students 18 and older right now." };

    const handle = await uniqueHandle(tx as unknown as Db, email);
    const [u] = await tx.insert(users).values({ email, emailVerifiedEdu: true, role: admin ? "admin" : "student", handle }).returning();
    const userId = u!.id;
    await tx.insert(studentProfiles).values({ userId, school: schoolFromEmail(email) });
    await tx.insert(preferences).values({ userId });
    await tx.insert(consents).values([
      { userId, kind: "age", value: "18+", version: TERMS_VERSION, text: AGE_CONSENT_TEXT },
      { userId, kind: "terms", value: "accepted", version: TERMS_VERSION, text: "Accepted the Plug terms and privacy policy at sign-up." },
    ]);
    await tx.insert(referralCodes).values({ code: handle, ownerId: userId, kind: "friend", label: "personal link" }).onConflictDoNothing();
    await recordReferral(tx as unknown as Db, userId, meta.attribution ?? cookieAttribution);
    await audit(tx as unknown as Db, userId, "signup", undefined, { consentVersion: CONSENT_VERSION });
    return { ok: true as const, userId, email, role: u!.role, isNew: true, next: "/onboarding/1" };
  });
}

/** Latest magic link for an email (local dev and e2e only; the caller enforces PLUG_ENV=local). */
export async function lastMagicLink(email: string, db: Db = getDb()): Promise<string | null> {
  const [row] = await db
    .select({ meta: authTokens.meta })
    .from(authTokens)
    .where(and(eq(authTokens.email, email.trim().toLowerCase()), isNull(authTokens.usedAt)))
    .orderBy(sql`created_at desc`)
    .limit(1);
  const link = row?.meta?.link;
  return typeof link === "string" ? link : null;
}
