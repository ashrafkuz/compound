// Worker entry: pg-boss queues, schedules and handlers. Each handler calls a pure, tested function.
import PgBoss from "pg-boss";
import { cycleFor, JOBS, log, type RunStudentPayload, type SubmitPayload } from "@plug/core";
import { closeDb, getDb, databaseUrl } from "@plug/db";
import { ensureDefaultSources, refreshCatalog } from "@plug/sources";
import { createDefaultDeps } from "./deps";
import { runDigestSchedule, sendDigest } from "./digest";
import { handleInboundEmail } from "./inbound";
import { deleteUserData, runRetention } from "./privacy";
import { runStudent, studentsDueForRun } from "./run";
import { submitApplication } from "./submit";
import { updateVoice } from "./voice";
import "./fake";

const TZ = "America/Los_Angeles";

async function main() {
  // Small pool: Supabase's session pooler allows ~15 clients in total (DB_POOL_MAX covers the app's own pool).
  const boss = new PgBoss({ connectionString: databaseUrl(), max: Number(process.env.BOSS_POOL_MAX ?? 4) });
  boss.on("error", (e) => log.error("pg-boss error", { error: e.message }));
  await boss.start();
  for (const name of Object.values(JOBS)) await boss.createQueue(name);

  const deps = await createDefaultDeps({
    enqueueSubmit: async (p: SubmitPayload) => {
      // singletonKey keeps one submit job per application in flight; the advisory lock does the rest.
      await boss.send(JOBS.submitApplication, p, { singletonKey: `submit:${p.applicationId}`, retryLimit: 2, retryDelay: 60 });
    },
  });

  await boss.schedule(JOBS.catalogRefresh, "0 2 * * *", {}, { tz: TZ });
  await boss.schedule(JOBS.runSchedule, "*/15 * * * *", {}, { tz: TZ });
  await boss.schedule(JOBS.digestSchedule, "*/15 * * * *", {}, { tz: TZ });
  await boss.schedule(JOBS.retention, "30 3 * * *", {}, { tz: TZ });
  await boss.schedule(JOBS.voiceUpdate, "0 4 * * 0", {}, { tz: TZ });

  // A fresh database has no sources to crawl; register the curated defaults (idempotent).
  try {
    const ids = await ensureDefaultSources(getDb());
    log.info("default sources ready", { count: ids.length });
  } catch (e) {
    log.error("could not register default sources", { error: (e as Error).message });
  }

  await boss.work(JOBS.catalogRefresh, async () => {
    const summary = await refreshCatalog(getDb(), {});
    log.info("catalog refreshed", { ...summary, perSource: undefined, cycle: cycleFor() });
  });

  await boss.work(JOBS.runSchedule, async () => {
    for (const userId of await studentsDueForRun(getDb(), new Date())) {
      await boss.send(JOBS.runStudent, { userId, reason: "schedule" } satisfies RunStudentPayload, { singletonKey: `run:${userId}`, singletonSeconds: 3600 });
    }
  });

  await boss.work<RunStudentPayload>(JOBS.runStudent, { batchSize: 1 }, async ([job]) => {
    const r = await runStudent(job!.data.userId, deps);
    log.info("run finished", { runId: r.runId, summary: r.summary, costCents: r.costCents });
  });

  await boss.work<SubmitPayload>(JOBS.submitApplication, { batchSize: 1 }, async ([job]) => {
    const r = await submitApplication(job!.data.applicationId, deps, { approvedBy: job!.data.approvedBy, confirmCap: (job!.data as SubmitPayload & { confirmCap?: boolean }).confirmCap });
    log.info("submit", { applicationId: job!.data.applicationId, status: r.status, reasons: r.reasons });
  });

  await boss.work(JOBS.digestSchedule, async () => {
    await runDigestSchedule(deps, async (p) => { await boss.send(JOBS.digestSend, p, { singletonKey: `digest:${p.userId}:${p.forDate}` }); });
  });
  await boss.work<{ userId: string; forDate: string }>(JOBS.digestSend, async ([job]) => {
    await sendDigest(job!.data.userId, job!.data.forDate, deps);
  });

  await boss.work<{ inboundEmailId: string }>(JOBS.inboundEmail, async ([job]) => {
    await handleInboundEmail(job!.data.inboundEmailId, deps);
  });

  await boss.work(JOBS.retention, async () => {
    log.info("retention", await runRetention(deps));
  });

  await boss.work<{ userId: string }>(JOBS.deleteUser, async ([job]) => {
    await deleteUserData(job!.data.userId, deps);
  });

  await boss.work<{ userId?: string }>(JOBS.voiceUpdate, async ([job]) => {
    const db = getDb();
    const ids = job!.data?.userId ? [job!.data.userId] : (await db.execute(`select distinct a.user_id from application_answers aa join applications a on a.id = aa.application_id where aa.edited`) as unknown as Array<{ user_id: string }>).map((r) => r.user_id);
    for (const userId of ids) await updateVoice(userId, { ...deps, voice: deps.voice! });
  });

  log.info("worker started", { queues: Object.values(JOBS) });
  const stop = async () => {
    await boss.stop({ graceful: true, timeout: 30_000 });
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  log.error("worker crashed", { error: (e as Error).message });
  process.exit(1);
});
