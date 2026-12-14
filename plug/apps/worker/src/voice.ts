import { and, eq, gt, isNotNull } from "drizzle-orm";
import { loadStudentContext, schema as s } from "@plug/db";
import type { VoiceDeps, WorkerDeps } from "./deps";

/** Weekly: learn from the student's edits to drafted answers (application_answers.edited) since the last update. */
export async function updateVoice(userId: string, deps: Pick<WorkerDeps, "db" | "now"> & { voice: VoiceDeps }): Promise<{ updated: boolean; edits: number; version?: number }> {
  const { db } = deps;
  const [current] = await db.select().from(s.voiceProfiles).where(eq(s.voiceProfiles.userId, userId));
  let profile = current?.profile ?? null;
  if (!profile) {
    const ctx = await loadStudentContext(db, userId);
    if (!ctx) return { updated: false, edits: 0 };
    profile = deps.voice.buildVoiceProfile({ samples: ctx.writingSamples, interview: ctx.interview });
  }
  const since = current?.updatedAt ?? "1970-01-01T00:00:00Z";
  const rows = await db.select({ before: s.applicationAnswers.originalAnswer, after: s.applicationAnswers.answer })
    .from(s.applicationAnswers).innerJoin(s.applications, eq(s.applications.id, s.applicationAnswers.applicationId))
    .where(and(eq(s.applications.userId, userId), eq(s.applicationAnswers.edited, true), isNotNull(s.applicationAnswers.originalAnswer), gt(s.applicationAnswers.updatedAt, since)));
  const edits = rows.filter((r) => r.before && r.before !== r.after).map((r) => ({ before: r.before!, after: r.after }));
  if (!edits.length && current) return { updated: false, edits: 0 };
  const next = edits.length ? deps.voice.learnFromEdits(profile, edits) : profile;
  const version = (current?.version ?? 0) + 1;
  const at = deps.now().toISOString();
  await db.insert(s.voiceProfiles).values({ userId, profile: next, version, updatedAt: at })
    .onConflictDoUpdate({ target: s.voiceProfiles.userId, set: { profile: next, version, updatedAt: at } });
  return { updated: true, edits: edits.length, version };
}
