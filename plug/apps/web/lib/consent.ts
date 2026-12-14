import { and, desc, eq } from "drizzle-orm";
import type { Tx } from "@plug/db";
import { consents } from "@plug/db/schema";
import { AUTOPILOT_LEVELS, CONSENT_VERSION } from "@plug/core/checks/autopilot";

export const SMS_CONSENT_TEXT =
  "By checking this box, I agree to receive recurring automated text messages from Plug about my applications, matches and deadlines at the number above. Consent is not a condition of any purchase. Message frequency varies, up to 1 per day. Message and data rates may apply. Reply STOP to cancel or HELP for help.";

export function consentTextFor(level: number): string {
  return AUTOPILOT_LEVELS.find((l) => l.level === level)?.consent ?? "";
}

/** Highest autopilot level the student has consented to at the current consent version. */
export async function consentedLevel(tx: Tx, userId: string): Promise<number | null> {
  const rows = await tx
    .select({ value: consents.value, version: consents.version })
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.kind, "autopilot_level")))
    .orderBy(desc(consents.createdAt))
    .limit(1);
  const r = rows[0];
  if (!r || r.version !== CONSENT_VERSION) return null;
  return Number(r.value);
}

/**
 * Consent is needed for any move to a higher level than the last consented one (or when the consent
 * text version changed). Moving down never needs a new consent, but it's recorded anyway.
 */
export function needsConsent(current: number | null, next: number): boolean {
  return current === null || next > current;
}

export async function recordAutopilotConsent(tx: Tx, userId: string, level: number) {
  await tx.insert(consents).values({ userId, kind: "autopilot_level", value: String(level), version: CONSENT_VERSION, text: consentTextFor(level) });
}
