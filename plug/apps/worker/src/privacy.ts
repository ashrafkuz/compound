import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { log } from "@plug/core";
import { schema as s, type Bucket } from "@plug/db";
import type { WorkerDeps } from "./deps";

export const BUCKETS: Bucket[] = ["resumes", "screenshots", "inbound", "recordings", "exports"];
const DAY = 86_400_000;

type Deps = Pick<WorkerDeps, "db" | "storage" | "now">;

function screenshotPaths(rows: Array<{ screenshotPath: string | null; payload: Record<string, any> }>): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.screenshotPath) out.add(r.screenshotPath);
    if (Array.isArray(r.payload?.screenshots)) for (const p of r.payload.screenshots) if (typeof p === "string") out.add(p);
  }
  return [...out];
}

/**
 * One-click delete (docs/07 section 3): every row (cascading from users), every Storage file under the
 * student's prefixes in every bucket plus any path a row points at, audit rows about them, and a
 * completion record in deletion_requests.
 */
export async function deleteUserData(userId: string, partial: Partial<Deps> = {}): Promise<{ deleted: boolean; files: number }> {
  const { getDb, getStorage } = await import("@plug/db");
  const db = partial.db ?? getDb();
  const storage = partial.storage ?? getStorage();
  const now = (partial.now ?? (() => new Date()))();
  const [user] = await db.select().from(s.users).where(eq(s.users.id, userId));
  if (!user) {
    await db.update(s.deletionRequests).set({ completedAt: now.toISOString() }).where(and(eq(s.deletionRequests.userId, userId), isNull(s.deletionRequests.completedAt)));
    return { deleted: false, files: 0 };
  }

  // Files first, while the rows still say where they are.
  const resumes = (await db.select({ p: s.resumes.storagePath }).from(s.resumes).where(eq(s.resumes.userId, userId))).map((r) => r.p);
  const appIds = (await db.select({ id: s.applications.id }).from(s.applications).where(eq(s.applications.userId, userId))).map((r) => r.id);
  const events = appIds.length ? await db.select({ screenshotPath: s.applicationEvents.screenshotPath, payload: s.applicationEvents.payload }).from(s.applicationEvents).where(inArray(s.applicationEvents.applicationId, appIds)) : [];
  const inbound = (await db.select({ p: s.inboundEmails.rawPath }).from(s.inboundEmails).where(eq(s.inboundEmails.userId, userId))).map((r) => r.p).filter((p): p is string => !!p);
  const shots = screenshotPaths(events);
  await storage.remove("resumes", resumes);
  await storage.remove("screenshots", shots);
  await storage.remove("inbound", inbound);
  for (const b of BUCKETS) await storage.removePrefix(b, `${userId}/`);

  await db.transaction(async (tx) => {
    await tx.update(s.qaItems).set({ reviewedBy: null }).where(eq(s.qaItems.reviewedBy, userId));
    await tx.update(s.referrals).set({ referrerId: null }).where(eq(s.referrals.referrerId, userId));
    await tx.delete(s.referralCodes).where(eq(s.referralCodes.ownerId, userId));
    await tx.delete(s.killSwitches).where(and(eq(s.killSwitches.scope, "user"), eq(s.killSwitches.key, userId)));
    await tx.delete(s.authTokens).where(eq(s.authTokens.email, user.email));
    await tx.execute(sql`delete from audit_log where actor = ${"user:" + userId} or target = ${userId} or payload->>'userId' = ${userId}
      ${appIds.length ? sql`or target in ${sql.raw(`(${appIds.map((id) => `'${id}'`).join(",")})`)}` : sql``}`);
    await tx.delete(s.users).where(eq(s.users.id, userId)); // cascades to every student-owned table
    const pending = await tx.update(s.deletionRequests).set({ completedAt: now.toISOString() }).where(and(eq(s.deletionRequests.userId, userId), isNull(s.deletionRequests.completedAt))).returning({ id: s.deletionRequests.id });
    if (!pending.length) await tx.insert(s.deletionRequests).values({ userId, email: user.email, requestedAt: now.toISOString(), completedAt: now.toISOString() });
    await tx.insert(s.auditLog).values({ actor: "system", action: "user.deleted", target: null, payload: { at: now.toISOString() } });
  });
  log.info("user data deleted", { files: resumes.length + shots.length + inbound.length });
  return { deleted: true, files: resumes.length + shots.length + inbound.length };
}

/** Audit actions that are operational logs (kept 30 days). Submissions and kill switches are evidence and stay. */
const LOGISH_ACTIONS = ["application.submit_blocked", "digest.sent", "inbound.classified", "run.error", "source.error"];

/** Daily: screenshots older than a year, raw inbound email older than 90 days, operational logs older than 30 days. */
export async function runRetention(partial: Partial<Deps> = {}) {
  const { getDb, getStorage } = await import("@plug/db");
  const db = partial.db ?? getDb();
  const storage = partial.storage ?? getStorage();
  const now = (partial.now ?? (() => new Date()))();
  const yearAgo = new Date(now.getTime() - 365 * DAY).toISOString();
  const d90 = new Date(now.getTime() - 90 * DAY).toISOString();
  const d30 = new Date(now.getTime() - 30 * DAY).toISOString();

  const old = await db.select({ id: s.applicationEvents.id, screenshotPath: s.applicationEvents.screenshotPath, payload: s.applicationEvents.payload })
    .from(s.applicationEvents).where(and(lt(s.applicationEvents.createdAt, yearAgo), sql`(screenshot_path is not null or payload ? 'screenshots')`));
  const shots = screenshotPaths(old);
  await storage.remove("screenshots", shots);
  if (old.length) {
    await db.execute(sql`update application_events set screenshot_path = null, payload = (payload - 'screenshots') || '{"screenshotsExpired": true}'::jsonb
      where id in ${sql.raw(`(${old.map((o) => `'${o.id}'`).join(",")})`)}`);
  }
  await db.execute(sql`delete from blobs where bucket in ('screenshots', 'recordings') and created_at < ${yearAgo}`);

  const raw = await db.select({ id: s.inboundEmails.id, rawPath: s.inboundEmails.rawPath }).from(s.inboundEmails)
    .where(and(lt(s.inboundEmails.receivedAt, d90), sql`(raw_path is not null or body_text is not null)`));
  await storage.remove("inbound", raw.map((r) => r.rawPath).filter((p): p is string => !!p));
  if (raw.length) await db.update(s.inboundEmails).set({ rawPath: null, bodyText: null }).where(inArray(s.inboundEmails.id, raw.map((r) => r.id)));
  await db.execute(sql`delete from blobs where bucket = 'inbound' and created_at < ${d90}`);

  const logs = await db.delete(s.auditLog).where(and(lt(s.auditLog.createdAt, d30), inArray(s.auditLog.action, LOGISH_ACTIONS))).returning({ id: s.auditLog.id });
  const tokens = await db.delete(s.authTokens).where(lt(s.authTokens.expiresAt, d30)).returning({ id: s.authTokens.id });
  await db.execute(sql`delete from ats_session_leases where expires_at < ${now.toISOString()}`);
  await db.execute(sql`delete from ats_rate_limits where last_submit_at < ${new Date(now.getTime() - DAY).toISOString()}`);
  await db.execute(sql`delete from blobs where bucket = 'exports' and created_at < ${new Date(now.getTime() - 7 * DAY).toISOString()}`);
  return { screenshots: shots.length, inbound: raw.length, logs: logs.length, authTokens: tokens.length };
}
