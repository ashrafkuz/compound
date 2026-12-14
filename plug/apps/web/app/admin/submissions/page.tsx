import { desc, eq, inArray, isNotNull, and } from "drizzle-orm";
import { getDb } from "@plug/db";
import { applicationEvents, applications, firms, programs, users } from "@plug/db/schema";

export default async function Submissions() {
  const db = getDb();
  const rows = await db
    .select({ a: applications, email: users.email, title: programs.title, firm: firms.name, ats: programs.atsType })
    .from(applications).innerJoin(users, eq(users.id, applications.userId)).innerJoin(programs, eq(programs.id, applications.programId)).innerJoin(firms, eq(firms.id, programs.firmId))
    .where(inArray(applications.status, ["submitting", "submitted", "assessment", "interview", "offer", "rejected", "failed", "needs_you", "queued"]))
    .orderBy(desc(applications.updatedAt)).limit(100);
  const ids = rows.map((r) => r.a.id);
  const shots = ids.length ? await db.select({ id: applicationEvents.id, applicationId: applicationEvents.applicationId, kind: applicationEvents.kind }).from(applicationEvents).where(and(inArray(applicationEvents.applicationId, ids), isNotNull(applicationEvents.screenshotPath))) : [];
  return (
    <>
      <h1>Submission audit</h1>
      <table>
        <thead><tr><th>Updated</th><th>Student</th><th>Firm / program</th><th>ATS</th><th>Status</th><th>Level</th><th>Cap slot</th><th>Confirmation</th><th>Screenshots</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.a.id}>
            <td>{r.a.updatedAt.slice(0, 16)}</td><td>{r.email}</td><td>{r.firm}: {r.title}</td><td>{r.ats}</td><td>{r.a.status}</td><td>{r.a.autopilotLevelUsed ?? ""}</td><td>{r.a.capSlot ? "yes" : ""}</td>
            <td className="max-w-xs text-xs">{r.a.confirmation ? JSON.stringify(r.a.confirmation).slice(0, 160) : ""}</td>
            <td className="flex flex-wrap gap-1">{shots.filter((s) => s.applicationId === r.a.id).map((s) => (
              // eslint-disable-next-line @next/next/no-img-element
              <a key={s.id} href={`/api/screenshots/${s.id}`} target="_blank" rel="noreferrer"><img src={`/api/screenshots/${s.id}`} alt={s.kind} className="h-16 w-auto border border-line" /></a>
            ))}</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}
