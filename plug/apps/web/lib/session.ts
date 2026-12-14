import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@plug/db";
import { users } from "@plug/db/schema";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession, type SessionClaims } from "./auth";

export async function getSession(): Promise<SessionClaims | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}

/** Session plus a fresh check that the account still exists and isn't deleted. */
export async function getUser() {
  const s = await getSession();
  if (!s) return null;
  const [u] = await getDb().select().from(users).where(eq(users.id, s.userId));
  if (!u || u.deletedAt) return null;
  return { ...s, role: u.role, handle: u.handle, autoSubmitEnabled: u.autoSubmitEnabled, createdAt: u.createdAt };
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getUser>>>;

export async function requireUser(next?: string): Promise<CurrentUser> {
  const u = await getUser();
  if (!u) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return u;
}

/** Admin pages: role is re-read from the database on every request, never trusted from the cookie. */
export async function requireAdmin(): Promise<CurrentUser> {
  const u = await requireUser("/admin");
  if (u.role !== "admin") redirect("/queue");
  return u;
}

export async function startSession(claims: SessionClaims) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession(claims), sessionCookieOptions());
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
