import { and, eq, inArray } from "drizzle-orm";
import { getDb, withUser } from "@plug/db";
import { applications, firms, matches, programs, users } from "@plug/db/schema";
import { verifyUserToken } from "@/lib/auth";
import { buildIcs, type IcsEvent } from "@/lib/ics";
import { getEntitlements } from "@/lib/entitlements-db";
import { interviewEvents } from "@/lib/tracker-data";

export const dynamic = "force-dynamic";

/** Signed per-student .ics feed: deadlines, program open dates and interviews. URL: /api/calendar/<token>.ics */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params;
  const userId = verifyUserToken("ics", raw.replace(/\.ics$/, ""));
  if (!userId) return new Response("Not found", { status: 404 });
  const [u] = await getDb().select({ deletedAt: users.deletedAt }).from(users).where(eq(users.id, userId));
  if (!u || u.deletedAt) return new Response("Not found", { status: 404 });
  const ent = await getEntitlements(userId);
  if (!ent.features.calendarFeed) return new Response("The calendar feed needs a Season Pass.", { status: 402 });

  const host = (process.env.APP_URL ?? "http://localhost:3000").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const { rows, interviews } = await withUser(userId, async (tx) => {
    const apps = await tx.select({ programId: applications.programId, status: applications.status }).from(applications).where(eq(applications.userId, userId));
    const matched = await tx.select({ programId: matches.programId }).from(matches).where(and(eq(matches.userId, userId), eq(matches.hidden, false)));
    const skip = new Set(apps.filter((a) => ["skipped", "rejected", "closed"].includes(a.status)).map((a) => a.programId));
    const ids = [...new Set([...apps.map((a) => a.programId), ...matched.map((m) => m.programId)])].filter((id) => !skip.has(id));
    const rows = ids.length
      ? await tx.select({ id: programs.id, title: programs.title, firm: firms.name, opensAt: programs.opensAt, closesAt: programs.closesAt, url: programs.applyUrl }).from(programs).innerJoin(firms, eq(firms.id, programs.firmId)).where(inArray(programs.id, ids))
      : [];
    return { rows, interviews: await interviewEvents(userId) };
  });
  const now = Date.now();
  const events: IcsEvent[] = [];
  for (const r of rows) {
    if (r.closesAt && new Date(r.closesAt).getTime() > now - 30 * 86_400_000) events.push({ uid: `deadline-${r.id}@${host}`, start: new Date(r.closesAt), allDay: true, summary: `Deadline: ${r.firm}, ${r.title}`, url: r.url });
    if (r.opensAt && new Date(r.opensAt).getTime() > now) events.push({ uid: `opens-${r.id}@${host}`, start: new Date(r.opensAt), allDay: true, summary: `Opens: ${r.firm}, ${r.title}`, url: r.url });
  }
  for (const i of interviews) {
    const at = typeof i.e.payload?.at === "string" ? new Date(i.e.payload.at) : null;
    if (at && !Number.isNaN(at.getTime())) events.push({ uid: `interview-${i.e.id}@${host}`, start: at, durationMinutes: 45, summary: `Interview: ${i.firm}, ${i.title}` });
  }
  return new Response(buildIcs({ name: "Plug deadlines", events }), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" } });
}
