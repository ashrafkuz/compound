import { and, desc, eq, isNotNull } from "drizzle-orm";
import { withUser } from "@plug/db";
import { applicationEvents, applications, firms, inboundEmails, matches, programs } from "@plug/db/schema";

export interface TrackerRow {
  id: string; programId: string; firm: string; program: string; type: string; status: string; closesAt: string | null; opensAt: string | null;
  submittedAt: string | null; updatedAt: string; applyUrl: string; isMatchOnly: boolean;
}

export async function loadTracker(userId: string): Promise<{ rows: TrackerRow[]; unplaced: Array<{ id: string; from: string | null; subject: string | null; receivedAt: string; classification: string | null }> }> {
  return withUser(userId, async (tx) => {
    const apps = await tx
      .select({ a: applications, p: programs, firm: firms.name })
      .from(applications)
      .innerJoin(programs, eq(programs.id, applications.programId))
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(eq(applications.userId, userId))
      .orderBy(desc(applications.updatedAt));
    const appProgramIds = new Set(apps.map((r) => r.a.programId));
    const found = await tx
      .select({ m: matches, p: programs, firm: firms.name })
      .from(matches)
      .innerJoin(programs, eq(programs.id, matches.programId))
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(and(eq(matches.userId, userId), eq(matches.hidden, false), eq(programs.status, "live")))
      .orderBy(desc(matches.priority))
      .limit(40);
    const unplaced = await tx
      .select({ id: inboundEmails.id, from: inboundEmails.fromAddr, subject: inboundEmails.subject, receivedAt: inboundEmails.receivedAt, classification: inboundEmails.classification })
      .from(inboundEmails)
      .where(and(eq(inboundEmails.userId, userId), eq(inboundEmails.placed, false)))
      .orderBy(desc(inboundEmails.receivedAt))
      .limit(20);
    const rows: TrackerRow[] = [
      ...apps.map((r) => ({ id: r.a.id, programId: r.p.id, firm: r.firm, program: r.p.title, type: r.p.programType, status: r.a.status, closesAt: r.p.closesAt, opensAt: r.p.opensAt, submittedAt: r.a.submittedAt, updatedAt: r.a.updatedAt, applyUrl: r.p.applyUrl, isMatchOnly: false })),
      ...found.filter((r) => !appProgramIds.has(r.p.id)).map((r) => ({ id: r.m.id, programId: r.p.id, firm: r.firm, program: r.p.title, type: r.p.programType, status: "found", closesAt: r.p.closesAt, opensAt: r.p.opensAt, submittedAt: null, updatedAt: r.m.updatedAt, applyUrl: r.p.applyUrl, isMatchOnly: true })),
    ];
    return { rows, unplaced };
  });
}

export async function loadTimeline(userId: string, applicationId: string) {
  return withUser(userId, async (tx) => {
    const [row] = await tx.select({ a: applications, p: programs, firm: firms.name }).from(applications).innerJoin(programs, eq(programs.id, applications.programId)).innerJoin(firms, eq(firms.id, programs.firmId)).where(and(eq(applications.id, applicationId), eq(applications.userId, userId)));
    if (!row) return null;
    const events = await tx.select().from(applicationEvents).where(eq(applicationEvents.applicationId, applicationId)).orderBy(applicationEvents.createdAt);
    return { ...row, events };
  });
}

export async function interviewEvents(userId: string) {
  return withUser(userId, (tx) =>
    tx.select({ e: applicationEvents, title: programs.title, firm: firms.name })
      .from(applicationEvents)
      .innerJoin(applications, eq(applications.id, applicationEvents.applicationId))
      .innerJoin(programs, eq(programs.id, applications.programId))
      .innerJoin(firms, eq(firms.id, programs.firmId))
      .where(and(eq(applications.userId, userId), eq(applicationEvents.kind, "interview"), isNotNull(applicationEvents.payload))),
  );
}
