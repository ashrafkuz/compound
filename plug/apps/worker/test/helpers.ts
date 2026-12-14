import { eq } from "drizzle-orm";
import { getDb, getStorage, schema as s } from "@plug/db";

export async function userId(email: string): Promise<string> {
  const [u] = await getDb().select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  if (!u) throw new Error(`no user ${email}`);
  return u.id;
}

export async function giveSeasonPass(uid: string, now = new Date()) {
  await getDb().insert(s.passes).values({ userId: uid, planCode: "season", startsAt: new Date(now.getTime() - 86_400_000).toISOString(), endsAt: new Date(now.getTime() + 100 * 86_400_000).toISOString(), promo: "test" });
}

export async function enableAutopilot(uid: string, level: 2 | 3) {
  await getDb().update(s.users).set({ autoSubmitEnabled: true }).where(eq(s.users.id, uid));
  await getDb().update(s.preferences).set({ autopilotLevel: level }).where(eq(s.preferences.userId, uid));
  await getDb().insert(s.consents).values({ userId: uid, kind: "autopilot_level", value: String(level), version: "test", text: "test consent" });
}

/** The seed records a resume row but no file; put a synthetic PDF in Storage so uploads work. */
export async function putResume(uid: string) {
  const [r] = await getDb().select().from(s.resumes).where(eq(s.resumes.userId, uid));
  await getStorage().put("resumes", r!.storagePath, Buffer.from("%PDF-1.4 synthetic resume"), "application/pdf");
}

export const MAYA = "maya.testwell@berkeley.edu";
export const DEV = "dev.synthetic@berkeley.edu";
export const ROSA = "rosa.example@berkeley.edu";
export const SAM = "sam.fixture@berkeley.edu";
