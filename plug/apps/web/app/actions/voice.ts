"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { loadStudentContext, withUser } from "@plug/db";
import { preferences, voiceProfiles } from "@plug/db/schema";
import { requireUser } from "@/lib/session";
import { bool, lines } from "@/lib/forms";
import { buildVoiceProfile } from "@/lib/integrations";

export async function saveVoiceSettingsAction(form: FormData) {
  const user = await requireUser();
  const rules = lines(form, "rules", 30).map((r) => r.slice(0, 120));
  const strict = bool(form, "strict");
  const alwaysReview = bool(form, "alwaysReviewEssays");
  await withUser(user.userId, async (tx) => {
    const [existing] = await tx.select().from(voiceProfiles).where(eq(voiceProfiles.userId, user.userId));
    let profile = existing?.profile;
    if (!profile) {
      const ctx = await loadStudentContext(tx, user.userId);
      profile = await buildVoiceProfile({ samples: ctx?.writingSamples ?? [], interview: ctx?.interview ?? {}, personalRules: rules, strict });
    }
    const next = { ...profile, personalRules: rules, strict };
    await tx.insert(voiceProfiles).values({ userId: user.userId, profile: next }).onConflictDoUpdate({ target: voiceProfiles.userId, set: { profile: next, version: (existing?.version ?? 0) + 1, updatedAt: new Date().toISOString() } });
    await tx.update(preferences).set({ alwaysReviewEssays: alwaysReview, updatedAt: new Date().toISOString() }).where(eq(preferences.userId, user.userId));
  });
  redirect("/voice?saved=1");
}
