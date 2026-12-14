"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { JOBS, LIMITS } from "@plug/core";
import { audit, getDb, withUser } from "@plug/db";
import { consents, deletionRequests, preferences, studentProfiles, users } from "@plug/db/schema";
import { encryptJson } from "@plug/core";
import { requireUser, endSession } from "@/lib/session";
import { bool, int, str } from "@/lib/forms";
import { getEntitlements } from "@/lib/entitlements-db";
import { assertEntitled, EntitlementError } from "@/lib/entitlements";
import { consentedLevel, needsConsent, recordAutopilotConsent, SMS_CONSENT_TEXT } from "@/lib/consent";
import { verifyUserToken } from "@/lib/auth";
import { enqueue } from "@/lib/queue";

export interface SettingsState { error?: string; ok?: string }

export async function setAutopilotAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const user = await requireUser();
  const level = int(form, "autopilotLevel", 0, 3);
  if (level === null) return { error: "Pick a level." };
  const ent = await getEntitlements(user.userId);
  try {
    assertEntitled(ent, "autopilot_level", level);
  } catch (e) {
    if (e instanceof EntitlementError) return { error: e.message };
    throw e;
  }
  return withUser(user.userId, async (tx) => {
    const consented = await consentedLevel(tx, user.userId);
    if (needsConsent(consented, level) && !bool(form, "autopilotConsent")) return { error: "Moving up a level needs your OK. Read the note and check the box." };
    await recordAutopilotConsent(tx, user.userId, level);
    await tx.update(preferences).set({ autopilotLevel: level, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, user.userId));
    return { ok: "Autopilot level saved." };
  });
}

export async function savePreferencesAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const user = await requireUser();
  const ent = await getEntitlements(user.userId);
  const freq = str(form, "runFrequency");
  const channel = str(form, "digestChannel");
  const smsOptIn = channel === "email_sms";
  try {
    assertEntitled(ent, "run_frequency", freq);
    if (smsOptIn) assertEntitled(ent, "sms");
  } catch (e) {
    if (e instanceof EntitlementError) return { error: e.message };
    throw e;
  }
  const phone = str(form, "smsPhone", 40);
  return withUser(user.userId, async (tx) => {
    const [cur] = await tx.select().from(preferences).where(eq(preferences.userId, user.userId));
    const newlyOptedIn = smsOptIn && !cur?.smsOptInAt;
    if (newlyOptedIn && !bool(form, "smsConsent")) return { error: "Check the box to agree to texts, or pick email only." };
    if (newlyOptedIn && !/^\+?[\d\s().-]{10,}$/.test(phone)) return { error: "Add a phone number for texts." };
    const quiet = str(form, "quietUntil", 10);
    await tx.update(preferences).set({
      runFrequency: freq,
      digestChannel: ["email", "email_sms", "none"].includes(channel) ? channel : "email",
      digestTime: /^\d{2}:\d{2}$/.test(str(form, "digestTime")) ? str(form, "digestTime") : "07:30",
      maxSubmissionsPerRun: int(form, "maxPerRun", 1, LIMITS.perStudent.submissionsPerRun) ?? 15,
      quietUntil: /^\d{4}-\d{2}-\d{2}$/.test(quiet) ? quiet : null,
      showLowFit: bool(form, "showLowFit"),
      ...(newlyOptedIn ? { smsOptInAt: new Date().toISOString(), smsConsentText: SMS_CONSENT_TEXT } : {}),
      ...(!smsOptIn && cur?.smsOptInAt ? { smsOptInAt: null } : {}),
      updatedAt: new Date().toISOString(),
    }).where(eq(preferences.userId, user.userId));
    if (newlyOptedIn) {
      await tx.update(studentProfiles).set({ phoneEnc: encryptJson(phone) }).where(eq(studentProfiles.userId, user.userId));
      await tx.insert(consents).values({ userId: user.userId, kind: "sms", value: "opt_in", version: "2026-12-14", text: SMS_CONSENT_TEXT });
    }
    if (!smsOptIn && cur?.smsOptInAt) await tx.insert(consents).values({ userId: user.userId, kind: "sms", value: "opt_out", version: "2026-12-14", text: "Turned off texts in Settings." });
    return { ok: "Saved." };
  });
}

export async function quietModeAction(form: FormData) {
  const user = await requireUser();
  const days = int(form, "days", 0, 60) ?? 0;
  const until = days ? new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10) : null;
  await withUser(user.userId, (tx) => tx.update(preferences).set({ quietUntil: until, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, user.userId)));
  redirect("/settings?saved=quiet");
}

/** One-click delete: marks the account deleted now, signs out, and the worker removes every row and file within 24 hours. */
export async function deleteAccountAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const user = await requireUser();
  if (str(form, "confirm") !== "DELETE") return { error: "Type DELETE to confirm." };
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(deletionRequests).values({ userId: user.userId, email: user.email });
    await tx.update(users).set({ deletedAt: new Date().toISOString(), paused: true, autoSubmitEnabled: false }).where(eq(users.id, user.userId));
    await audit(tx, user.userId, "account.delete_requested");
  });
  await enqueue(JOBS.deleteUser, { userId: user.userId }, { singletonKey: `delete:${user.userId}` });
  await endSession();
  redirect("/?deleted=1");
}

export async function unsubscribeAction(form: FormData) {
  const userId = verifyUserToken("unsub", str(form, "t", 200));
  if (!userId) redirect("/unsubscribe");
  await applyUnsubscribe(userId);
  redirect("/unsubscribe?done=1");
}

async function applyUnsubscribe(userId: string) {
  const db = getDb();
  await db.update(preferences).set({ digestChannel: "none", smsOptInAt: null, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, userId));
  await db.insert(consents).values({ userId, kind: "email", value: "unsubscribed", version: "2026-12-14", text: "Unsubscribed from Plug emails via link." });
}
