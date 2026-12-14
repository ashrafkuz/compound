"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import { JOBS, cycleFor, sha256, type QuestionType } from "@plug/core";
import { loadProgram, loadStudentContext, withUser } from "@plug/db";
import { answerBank, applicationAnswers, applicationEvents, applications, preferences, programs } from "@plug/db/schema";
import { requireUser } from "@/lib/session";
import { enqueue } from "@/lib/queue";
import { regenerateAnswer } from "@/lib/integrations";
import { CAP_STATUSES, firmCap } from "@/lib/queue-data";

export type ActionResult = { ok: true; message: string; text?: string } | { ok: false; error: string; needsCapConfirm?: { cap: number; used: number } };

const Id = z.string().uuid();
const normQ = (q: string) => q.toLowerCase().replace(/\s+/g, " ").trim();

const SendInput = z.object({
  applicationId: Id,
  useCapSlot: z.boolean().default(false),
  edits: z.record(z.string(), z.string().max(20_000)).default({}),
});

export async function sendApplicationAction(input: z.input<typeof SendInput>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = SendInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something was off with that request. Refresh and try again." };
  const { applicationId, useCapSlot, edits } = parsed.data;

  const res = await withUser(user.userId, async (tx): Promise<ActionResult> => {
    const [row] = await tx.select({ a: applications, p: programs }).from(applications).innerJoin(programs, eq(programs.id, applications.programId)).where(and(eq(applications.id, applicationId), eq(applications.userId, user.userId)));
    if (!row) return { ok: false, error: "That application isn't in your queue anymore." };
    if (row.a.status === "needs_you") return { ok: false, error: "This one needs you to finish it on the firm's site. Your answers are ready to copy." };
    if (!["queued", "drafted"].includes(row.a.status)) return { ok: false, error: "That one's already been handled." };
    const ctx = await loadStudentContext(tx, user.userId);
    if (!ctx?.workAuth) return { ok: false, error: "Add your work authorization in Settings first. Plug never guesses it." };
    if (!ctx.resume) return { ok: false, error: "Upload your resume first." };

    if (row.a.requisitionKey) {
      const [dupe] = await tx.select({ id: applications.id }).from(applications).where(and(eq(applications.userId, user.userId), eq(applications.requisitionKey, row.a.requisitionKey), inArray(applications.status, CAP_STATUSES)));
      if (dupe) return { ok: false, error: "You've already applied to this exact role. Plug never sends twice." };
    }
    const cycle = row.a.cycle ?? cycleFor();
    const { cap, used } = await firmCap(tx, user.userId, row.p.firmId, cycle);
    if (cap !== null) {
      if (used >= cap) return { ok: false, error: `You've used all ${cap} of your slots at this firm this cycle.` };
      if (!useCapSlot) return { ok: false, error: "This firm caps applications.", needsCapConfirm: { cap, used } };
    }

    // Apply edits: keep the original draft, mark edited, and teach the answer bank.
    const answers = await tx.select().from(applicationAnswers).where(eq(applicationAnswers.applicationId, applicationId));
    let editedCount = 0;
    for (const a of answers) {
      const next = edits[a.id];
      if (next !== undefined && next.trim() && next.trim() !== a.answer.trim()) {
        await tx.update(applicationAnswers).set({ answer: next.trim(), edited: true, originalAnswer: a.originalAnswer ?? a.answer, updatedAt: new Date().toISOString() }).where(eq(applicationAnswers.id, a.id));
        await tx.insert(answerBank).values({ userId: user.userId, questionText: a.question, questionHash: sha256(normQ(a.question)), questionType: a.questionType, answerText: next.trim(), firmId: row.p.firmId, source: "edited" });
        editedCount++;
      } else {
        await tx.insert(answerBank).values({ userId: user.userId, questionText: a.question, questionHash: sha256(normQ(a.question)), questionType: a.questionType, answerText: a.answer, firmId: row.p.firmId, source: a.edited ? "edited" : "drafted" });
      }
    }
    const [pref] = await tx.select({ level: preferences.autopilotLevel }).from(preferences).where(eq(preferences.userId, user.userId));
    await tx.update(applications).set({ status: "submitting", capSlot: cap !== null, autopilotLevelUsed: pref?.level ?? 1, cycle, updatedAt: new Date().toISOString() }).where(eq(applications.id, applicationId));
    await tx.insert(applicationEvents).values({ applicationId, kind: "approved", payload: { by: "student", edited: editedCount, capSlot: cap !== null } });
    return { ok: true, message: "", ...(editedCount ? { text: String(editedCount) } : {}) };
  });
  if (!res.ok) return res;
  const q = await enqueue(JOBS.submitApplication, { applicationId, userId: user.userId, approvedBy: "student" }, { singletonKey: `submit:${applicationId}` });
  revalidatePath("/queue");
  return { ok: true, message: q.ok ? "Sending now. The confirmation will be saved to your tracker." : "Approved. Plug sends it on its next run and saves the confirmation to your tracker.", text: res.text };
}

export async function skipApplicationAction(applicationId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(applicationId).success) return { ok: false, error: "Bad request." };
  await withUser(user.userId, async (tx) => {
    await tx.update(applications).set({ status: "skipped", updatedAt: new Date().toISOString() }).where(and(eq(applications.id, applicationId), eq(applications.userId, user.userId), inArray(applications.status, ["queued", "drafted", "needs_you"])));
    await tx.insert(applicationEvents).values({ applicationId, kind: "skipped", payload: { by: "student" } });
  });
  revalidatePath("/queue");
  return { ok: true, message: "Skipped for this cycle." };
}

export async function neverFirmAction(applicationId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(applicationId).success) return { ok: false, error: "Bad request." };
  const firm = await withUser(user.userId, async (tx) => {
    const [row] = await tx.select({ firmId: programs.firmId }).from(applications).innerJoin(programs, eq(programs.id, applications.programId)).where(and(eq(applications.id, applicationId), eq(applications.userId, user.userId)));
    if (!row) return null;
    const [pref] = await tx.select({ ex: preferences.excludedFirms, pri: preferences.priorityFirms }).from(preferences).where(eq(preferences.userId, user.userId));
    const excluded = [...new Set([...(pref?.ex ?? []), row.firmId])];
    await tx.update(preferences).set({ excludedFirms: excluded, priorityFirms: (pref?.pri ?? []).filter((f) => f !== row.firmId), updatedAt: new Date().toISOString() }).where(eq(preferences.userId, user.userId));
    const pending = await tx.select({ id: applications.id }).from(applications).innerJoin(programs, eq(programs.id, applications.programId)).where(and(eq(applications.userId, user.userId), eq(programs.firmId, row.firmId), inArray(applications.status, ["found", "queued", "drafted", "needs_you"])));
    for (const p of pending) {
      await tx.update(applications).set({ status: "skipped", updatedAt: new Date().toISOString() }).where(eq(applications.id, p.id));
      await tx.insert(applicationEvents).values({ applicationId: p.id, kind: "skipped", payload: { by: "student", reason: "never_this_firm" } });
    }
    return row.firmId;
  });
  if (!firm) return { ok: false, error: "That application isn't in your queue anymore." };
  revalidatePath("/queue");
  return { ok: true, message: "Done. Plug won't apply there again." };
}

export async function saveAnswerAction(answerId: string, text: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(answerId).success || !text.trim() || text.length > 20_000) return { ok: false, error: "That answer can't be empty." };
  const ok = await withUser(user.userId, async (tx) => {
    const [a] = await tx.select().from(applicationAnswers).where(eq(applicationAnswers.id, answerId));
    if (!a) return false;
    if (a.answer.trim() === text.trim()) return true;
    await tx.update(applicationAnswers).set({ answer: text.trim(), edited: true, originalAnswer: a.originalAnswer ?? a.answer, updatedAt: new Date().toISOString() }).where(eq(applicationAnswers.id, answerId));
    return true;
  });
  return ok ? { ok: true, message: "Saved." } : { ok: false, error: "Couldn't find that answer." };
}

export async function regenerateAnswerAction(answerId: string, instruction: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(answerId).success) return { ok: false, error: "Bad request." };
  const ins = instruction.trim().slice(0, 300);
  const loaded = await withUser(user.userId, async (tx) => {
    const [row] = await tx.select({ ans: applicationAnswers, app: applications }).from(applicationAnswers).innerJoin(applications, eq(applications.id, applicationAnswers.applicationId)).where(and(eq(applicationAnswers.id, answerId), eq(applications.userId, user.userId)));
    if (!row) return null;
    const ctx = await loadStudentContext(tx, user.userId);
    const program = await loadProgram(tx, row.app.programId);
    const fields = (row.app.formSchema as { fields?: Array<{ id: string; maxLength?: number }> } | null)?.fields;
    const max = fields?.find((f) => f.id === row.ans.fieldId)?.maxLength;
    return { row, ctx, program, limit: max ? { chars: max } : undefined };
  });
  if (!loaded?.ctx || !loaded.program) return { ok: false, error: "Couldn't find that answer." };
  const drafted = await regenerateAnswer({
    ctx: loaded.ctx, program: loaded.program, question: loaded.row.ans.question, questionType: (loaded.row.ans.questionType ?? undefined) as QuestionType | undefined,
    current: loaded.row.ans.answer, instruction: ins || undefined, limit: loaded.limit,
  });
  if (!drafted) {
    await enqueue(JOBS.regenerateAnswer, { applicationId: loaded.row.app.id, answerId, instruction: ins || undefined });
    return { ok: true, message: "Plug is rewriting this one. Check back in a minute." };
  }
  await withUser(user.userId, async (tx) => {
    await tx.update(applicationAnswers).set({
      answer: drafted.answer, originalAnswer: loaded.row.ans.originalAnswer ?? loaded.row.ans.answer, evidence: drafted.evidence, factCheck: drafted.factCheck,
      lint: drafted.lint, voiceMatch: drafted.voiceMatch, updatedAt: new Date().toISOString(),
    }).where(eq(applicationAnswers.id, answerId));
    await tx.insert(applicationEvents).values({ applicationId: loaded.row.app.id, kind: "answer_regenerated", payload: { answerId, instruction: ins ? "yes" : "no" } });
  });
  revalidatePath("/queue");
  return { ok: true, message: "Rewritten.", text: drafted.answer };
}
