import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { cycleFor, type ApplicationStatus } from "@plug/core";
import { withUser, type Tx } from "@plug/db";
import { applicationAnswers, applicationEvents, applications, firmRules, firms, matches, programs } from "@plug/db/schema";

export const QUEUE_STATUSES = ["queued", "drafted", "needs_you"] as const;
export const CAP_STATUSES: ApplicationStatus[] = ["submitting", "submitted", "assessment", "interview", "offer", "rejected"];

export interface QueueAnswer { id: string; question: string; questionType: string | null; answer: string; edited: boolean; flags: string[]; maxLength: number | null }
export interface QueueCard {
  id: string; status: string; firm: string; firmId: string; program: string; programType: string; applyUrl: string; closesAt: string | null;
  fitReason: string | null; fit: number | null; needsYouReason: string | null; queueReasons: string[]; answers: QueueAnswer[];
  screenshots: Array<{ id: string; url: string }>; cap: number | null; capUsed: number;
}

export async function firmCap(tx: Tx, userId: string, firmId: string, cycle: string) {
  const [rule] = await tx.select().from(firmRules).where(and(eq(firmRules.firmId, firmId), eq(firmRules.cycle, cycle)));
  const cap = rule?.maxAppsPerCandidate ?? null;
  if (cap === null) return { cap: null, used: 0 };
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(applications)
    .innerJoin(programs, eq(programs.id, applications.programId))
    .where(and(eq(applications.userId, userId), eq(programs.firmId, firmId), eq(applications.capSlot, true), inArray(applications.status, CAP_STATUSES)));
  return { cap, used: r?.n ?? 0 };
}

function maxLen(formSchema: unknown, fieldId: string | null): number | null {
  const fields = (formSchema as { fields?: Array<{ id: string; maxLength?: number }> } | null)?.fields;
  return fields?.find((f) => f.id === fieldId)?.maxLength ?? null;
}

export async function loadQueue(userId: string): Promise<QueueCard[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx
      .select({ a: applications, p: programs, firm: firms.name, fit: matches.fit, reason: matches.reason })
      .from(applications)
      .innerJoin(programs, eq(programs.id, applications.programId))
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .leftJoin(matches, and(eq(matches.programId, applications.programId), eq(matches.userId, applications.userId)))
      .where(and(eq(applications.userId, userId), inArray(applications.status, [...QUEUE_STATUSES])))
      .orderBy(sql`${programs.closesAt} asc nulls last`);
    const ids = rows.map((r) => r.a.id);
    const answers = ids.length ? await tx.select().from(applicationAnswers).where(inArray(applicationAnswers.applicationId, ids)).orderBy(applicationAnswers.createdAt) : [];
    const shots = ids.length
      ? await tx.select({ id: applicationEvents.id, applicationId: applicationEvents.applicationId }).from(applicationEvents).where(and(inArray(applicationEvents.applicationId, ids), isNotNull(applicationEvents.screenshotPath))).orderBy(desc(applicationEvents.createdAt))
      : [];
    const out: QueueCard[] = [];
    for (const r of rows) {
      const { cap, used } = await firmCap(tx, userId, r.p.firmId, r.a.cycle ?? cycleFor());
      out.push({
        id: r.a.id, status: r.a.status, firm: r.firm, firmId: r.p.firmId, program: r.p.title, programType: r.p.programType, applyUrl: r.p.applyUrl, closesAt: r.p.closesAt,
        fitReason: r.reason ?? null, fit: r.fit ?? null, needsYouReason: r.a.needsYouReason, queueReasons: r.a.queueReasons,
        answers: answers.filter((x) => x.applicationId === r.a.id).map((x) => {
          const lint = x.lint as { hard?: Array<{ message: string }> } | null;
          const fc = x.factCheck as { unsupported?: string[] } | null;
          return {
            id: x.id, question: x.question, questionType: x.questionType, answer: x.answer, edited: x.edited, maxLength: maxLen(r.a.formSchema, x.fieldId),
            flags: [...(lint?.hard ?? []).map((f) => f.message), ...(fc?.unsupported ?? []).map((c) => `Couldn't back this up from your record: "${c}"`)],
          };
        }),
        screenshots: shots.filter((s) => s.applicationId === r.a.id).slice(0, 3).map((s) => ({ id: s.id, url: `/api/screenshots/${s.id}` })),
        cap, capUsed: used,
      });
    }
    return out;
  });
}
