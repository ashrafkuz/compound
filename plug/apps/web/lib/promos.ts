/** Founding cohort and referral rewards, applied when onboarding completes. */
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { PROMOS, log } from "@plug/core";
import { audit, getDb, type Db } from "@plug/db";
import { passes, referrals, users } from "@plug/db/schema";
import { foundingEligibleFor, seasonStart } from "./entitlements";

type Conn = Db;

export async function foundingStatus(conn: Conn, userId: string) {
  const [u] = await conn.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId));
  const [{ n } = { n: 0 }] = await conn.select({ n: sql<number>`count(*)::int` }).from(passes).where(eq(passes.promo, "founding"));
  const [mine] = await conn.select({ id: passes.id }).from(passes).where(and(eq(passes.userId, userId), eq(passes.promo, "founding")));
  return {
    eligible: u ? foundingEligibleFor({ userCreatedAt: u.createdAt, foundingPassesIssued: n, alreadyHasFounding: Boolean(mine) }) : false,
    issued: n,
    remaining: Math.max(0, PROMOS.foundingCohort.maxUsers - n),
  };
}

/** Add days to the user's active pass, or start a short Season Pass if they have none. */
export async function extendOrGrant(conn: Conn, userId: string, days: number, promo: string) {
  const now = new Date();
  const [active] = await conn
    .select()
    .from(passes)
    .where(and(eq(passes.userId, userId), isNull(passes.refundedAt), gt(passes.endsAt, now.toISOString())))
    .orderBy(sql`ends_at desc`)
    .limit(1);
  if (active) {
    const ends = new Date(new Date(active.endsAt).getTime() + days * 86_400_000).toISOString();
    await conn.update(passes).set({ endsAt: ends }).where(eq(passes.id, active.id));
  } else {
    await conn.insert(passes).values({ userId, planCode: "season", startsAt: now.toISOString(), endsAt: new Date(now.getTime() + days * 86_400_000).toISOString(), promo });
  }
}

export interface CompletionRewards { founding: boolean; referral: boolean }

export async function applyCompletionRewards(userId: string, db: Db = getDb()): Promise<CompletionRewards> {
  const out: CompletionRewards = { founding: false, referral: false };
  try {
    await db.transaction(async (tx) => {
      const conn = tx as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plug:founding_cohort'))`);
      const status = await foundingStatus(conn, userId);
      if (status.eligible) {
        await conn.insert(passes).values({ userId, planCode: PROMOS.foundingCohort.plan, startsAt: new Date().toISOString(), endsAt: PROMOS.foundingCohort.seasonEnds, promo: "founding" });
        await audit(conn, userId, "promo.founding");
        out.founding = true;
      }
    });
    await db.transaction(async (tx) => {
      const conn = tx as unknown as Db;
      const [ref] = await conn.select().from(referrals).where(and(eq(referrals.referredUserId, userId), eq(referrals.source, "friend"), isNull(referrals.activatedAt)));
      if (!ref) return;
      await conn.update(referrals).set({ activatedAt: new Date().toISOString() }).where(eq(referrals.id, ref.id));
      if (!ref.referrerId) return;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"plug:referral:" + ref.referrerId}))`);
      const [{ n } = { n: 0 }] = await conn
        .select({ n: sql<number>`count(*)::int` })
        .from(referrals)
        .where(and(eq(referrals.referrerId, ref.referrerId), isNotNull(referrals.rewardedAt), gt(referrals.rewardedAt, seasonStart().toISOString())));
      if (n >= PROMOS.referral.maxPerSeason) return;
      await extendOrGrant(conn, ref.referrerId, PROMOS.referral.extraDays, "referral");
      await extendOrGrant(conn, userId, PROMOS.referral.extraDays, "referral");
      await conn.update(referrals).set({ rewardedAt: new Date().toISOString() }).where(eq(referrals.id, ref.id));
      await audit(conn, userId, "referral.rewarded", ref.referrerId);
      out.referral = true;
    });
  } catch (e) {
    log.error("completion rewards failed", { error: String(e) });
  }
  return out;
}
