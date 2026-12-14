/** Student-scoped reads. Everything here runs through withUser, so RLS applies. */
import { eq, sql } from "drizzle-orm";
import { loadPrograms, loadStudentContext, withUser } from "@plug/db";
import { applications, programs, studentProfiles } from "@plug/db/schema";
import { previewMatches } from "./match-preview";

export async function profileRow(userId: string) {
  return withUser(userId, async (tx) => {
    const [p] = await tx.select().from(studentProfiles).where(eq(studentProfiles.userId, userId));
    return p ?? null;
  });
}

export async function studentContext(userId: string) {
  return withUser(userId, (tx) => loadStudentContext(tx, userId));
}

export async function previewFor(userId: string, limit?: number) {
  return withUser(userId, async (tx) => {
    const ctx = await loadStudentContext(tx, userId);
    if (!ctx) return [];
    const progs = await loadPrograms(tx, eq(programs.status, "live"));
    const applied = await tx.select({ programId: applications.programId }).from(applications).where(sql`${applications.userId} = ${userId} and ${applications.status} not in ('found','skipped')`);
    return previewMatches(ctx, progs, { appliedProgramIds: new Set(applied.map((a) => a.programId)), limit });
  });
}
