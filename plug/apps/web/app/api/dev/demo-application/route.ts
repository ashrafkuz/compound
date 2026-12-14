import { NextResponse, type NextRequest } from "next/server";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { cycleFor, env } from "@plug/core";
import { getDb, getStorage } from "@plug/db";
import { applicationAnswers, applicationEvents, applications, programs, users } from "@plug/db/schema";
import { demoPng } from "@/lib/png";

export const dynamic = "force-dynamic";

/**
 * Local dev and e2e only (404 elsewhere): put one realistic drafted application with a screenshot into a
 * student's queue, so the queue UI and screenshot ownership checks can be exercised without the worker.
 */
export async function POST(req: NextRequest) {
  if (env.environment !== "local") return new NextResponse("Not found", { status: 404 });
  const email = (req.nextUrl.searchParams.get("email") ?? "").toLowerCase();
  const db = getDb();
  const [u] = await db.select().from(users).where(eq(users.email, email));
  if (!u) return NextResponse.json({ error: "no such user" }, { status: 404 });
  const used = (await db.select({ id: applications.programId }).from(applications).where(eq(applications.userId, u.id))).map((r) => r.id);
  const [p] = await db.select().from(programs).where(and(eq(programs.status, "live"), used.length ? notInArray(programs.id, used) : sql`true`)).orderBy(programs.title).limit(1);
  if (!p) return NextResponse.json({ error: "no program left" }, { status: 409 });
  const result = await db.transaction(async (tx) => {
    const [app] = await tx.insert(applications).values({
      userId: u.id, programId: p.id, status: "queued", autopilotLevelUsed: 1, cycle: cycleFor(), requisitionKey: `${p.firmId}:${p.requisitionId ?? p.id}`,
      queueReasons: ["co-pilot: waiting for your tap"],
      formSchema: { ats: p.atsType, url: p.applyUrl, fields: [{ id: "q_why", label: "Why are you interested in this program?", kind: "textarea", required: true, maxLength: 1000, profileKey: "custom", confidence: 1 }] },
    }).returning();
    await tx.insert(applicationAnswers).values([
      { applicationId: app!.id, fieldId: "q_why", question: "Why are you interested in this program?", questionType: "why_firm", answer: "I ran weekend shifts at a coffee shop and cut opening prep from 50 to 35 minutes by reorganizing the stock room. I want to see how that kind of problem looks at a bigger scale, and this program is built for first and second year students like me.", factCheck: { ok: true, unsupported: [], claims: [] }, lint: { hard: [], soft: [] }, voiceMatch: 0.8 },
    ]);
    const shotPath = `${u.id}/${app!.id}/filled-1.png`;
    const [ev] = await tx.insert(applicationEvents).values({ applicationId: app!.id, kind: "filled", payload: { message: "Form filled (demo)." }, screenshotPath: shotPath }).returning();
    return { applicationId: app!.id, eventId: ev!.id, shotPath };
  });
  await getStorage().put("screenshots", result.shotPath, demoPng(), "image/png");
  return NextResponse.json({ applicationId: result.applicationId, screenshotUrl: `/api/screenshots/${result.eventId}` });
}
