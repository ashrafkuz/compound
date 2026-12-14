import { and, eq, gte, ne, sql } from "drizzle-orm";
import { activePass, getDb, withUser } from "@plug/db";
import { applications } from "@plug/db/schema";
import { entitlementsFor, seasonStart, type Entitlements } from "./entitlements";
import { foundingStatus } from "./promos";

/** Load a student's entitlements on the server. The client never decides these. */
export async function getEntitlements(userId: string, now = new Date()): Promise<Entitlements> {
  const { pass, draftsUsed } = await withUser(userId, async (tx) => {
    const pass = await activePass(tx, userId, now);
    const [r] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(applications)
      .where(and(eq(applications.userId, userId), ne(applications.status, "found"), gte(applications.createdAt, seasonStart(now).toISOString())));
    return { pass, draftsUsed: r?.n ?? 0 };
  });
  const founding = pass ? { eligible: false } : await foundingStatus(getDb(), userId);
  return entitlementsFor(pass, { draftsUsed, now, foundingEligible: founding.eligible });
}
