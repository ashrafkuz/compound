import { eq, inArray } from "drizzle-orm";
import { decryptJson, type EligibilityPrivate, type WorkAuthorization } from "@plug/core";
import { getStorage, withUser } from "@plug/db";
import * as s from "@plug/db/schema";
import { getUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** One-click data export: every row Plug holds about the student, plus their files (base64). Always free. */
export async function GET() {
  const user = await getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const uid = user.userId;
  const data = await withUser(uid, async (tx) => {
    const [account] = await tx.select({ id: s.users.id, email: s.users.email, handle: s.users.handle, createdAt: s.users.createdAt }).from(s.users).where(eq(s.users.id, uid));
    const [profile] = await tx.select().from(s.studentProfiles).where(eq(s.studentProfiles.userId, uid));
    const [wa] = await tx.select().from(s.workAuthorization).where(eq(s.workAuthorization.userId, uid));
    const [el] = await tx.select().from(s.eligibilityPrivate).where(eq(s.eligibilityPrivate.userId, uid));
    const apps = await tx.select().from(s.applications).where(eq(s.applications.userId, uid));
    const appIds = apps.map((a) => a.id);
    return {
      exportedAt: new Date().toISOString(),
      account,
      profile: profile ? { ...profile, phoneEnc: undefined, phone: profile.phoneEnc ? decryptJson<string>(profile.phoneEnc) : null } : null,
      workAuthorization: wa ? { ...decryptJson<WorkAuthorization>(wa.dataEnc), confirmedAt: wa.confirmedAt } : null,
      eligibility: el ? decryptJson<EligibilityPrivate>(el.dataEnc) : null,
      preferences: (await tx.select().from(s.preferences).where(eq(s.preferences.userId, uid)))[0] ?? null,
      consents: await tx.select().from(s.consents).where(eq(s.consents.userId, uid)),
      resumes: await tx.select().from(s.resumes).where(eq(s.resumes.userId, uid)),
      writingSamples: await tx.select().from(s.writingSamples).where(eq(s.writingSamples.userId, uid)),
      voiceProfile: (await tx.select().from(s.voiceProfiles).where(eq(s.voiceProfiles.userId, uid)))[0] ?? null,
      matches: await tx.select().from(s.matches).where(eq(s.matches.userId, uid)),
      answerBank: await tx.select().from(s.answerBank).where(eq(s.answerBank.userId, uid)),
      applications: apps,
      applicationAnswers: appIds.length ? await tx.select().from(s.applicationAnswers).where(inArray(s.applicationAnswers.applicationId, appIds)) : [],
      applicationEvents: appIds.length ? await tx.select().from(s.applicationEvents).where(inArray(s.applicationEvents.applicationId, appIds)) : [],
      runs: await tx.select().from(s.runs).where(eq(s.runs.userId, uid)),
      digests: await tx.select().from(s.digests).where(eq(s.digests.userId, uid)),
      inboundEmails: await tx.select().from(s.inboundEmails).where(eq(s.inboundEmails.userId, uid)),
      passes: await tx.select().from(s.passes).where(eq(s.passes.userId, uid)),
    };
  });
  const storage = getStorage();
  const files: Array<{ bucket: string; path: string; contentType?: string; base64: string }> = [];
  for (const r of data.resumes) {
    const f = await storage.get("resumes", r.storagePath);
    if (f) files.push({ bucket: "resumes", path: r.storagePath, contentType: f.contentType, base64: f.data.toString("base64") });
  }
  for (const e of data.applicationEvents) {
    if (!e.screenshotPath) continue;
    const f = await storage.get("screenshots", e.screenshotPath);
    if (f) files.push({ bucket: "screenshots", path: e.screenshotPath, contentType: f.contentType, base64: f.data.toString("base64") });
  }
  const body = JSON.stringify({ ...data, files }, null, 2);
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="plug-export.json"', "Cache-Control": "no-store" } });
}
