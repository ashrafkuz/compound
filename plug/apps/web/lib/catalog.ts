/** Public catalog reads (live programs are world-readable; see RLS policy read_live). */
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@plug/db";
import { firms, programs } from "@plug/db/schema";

export async function foundThisWeek(limit = 12) {
  try {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const rows = await getDb()
      .select({ id: programs.id, title: programs.title, firm: firms.name, closesAt: programs.closesAt, foundFirst: programs.foundFirst, type: programs.programType })
      .from(programs)
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(and(eq(programs.status, "live"), gt(programs.updatedAt, since)))
      .orderBy(desc(programs.foundFirst), desc(programs.updatedAt))
      .limit(limit);
    if (rows.length) return rows;
    return await getDb()
      .select({ id: programs.id, title: programs.title, firm: firms.name, closesAt: programs.closesAt, foundFirst: programs.foundFirst, type: programs.programType })
      .from(programs)
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(eq(programs.status, "live"))
      .orderBy(desc(programs.createdAt))
      .limit(limit);
  } catch {
    return [];
  }
}

export async function liveProgramCount() {
  try {
    const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(programs).where(eq(programs.status, "live"));
    return r?.n ?? 0;
  } catch {
    return 0;
  }
}
