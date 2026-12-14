import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, getDb, getStorage, resetTestDb, schema as s, seed } from "@plug/db";
import { runStudent } from "../src";
import { stubDeps } from "./stubs";
import { enableAutopilot, giveSeasonPass, MAYA, putResume, ROSA, SAM, userId } from "./helpers";

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
});
afterAll(closeDb);

async function appsOf(uid: string) {
  return getDb().select({ a: s.applications, firm: s.firms.name, p: s.programs }).from(s.applications)
    .innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .where(eq(s.applications.userId, uid));
}

describe("runStudent", () => {
  it("scout (level 0) matches but drafts nothing", async () => {
    const uid = await userId(SAM);
    const { deps, ats } = stubDeps();
    const r = await runStudent(uid, deps);
    expect(r.summary.level).toBe(0);
    expect(r.summary.matches).toBeGreaterThan(0);
    expect(await appsOf(uid)).toHaveLength(0);
    expect(ats.opened).toHaveLength(0);
  });

  it("co-pilot run on the free plan drafts up to 5, queues them, and never submits", async () => {
    const uid = await userId(MAYA);
    await putResume(uid);
    const { deps, ats } = stubDeps();
    const r = await runStudent(uid, deps);
    expect(r.summary.level).toBe(1);
    expect(r.summary.plan).toBe("free");
    expect(ats.submissions).toHaveLength(0);
    const apps = await appsOf(uid);
    expect(apps.length).toBeGreaterThan(0);
    expect(apps.length).toBeLessThanOrEqual(5);
    for (const { a } of apps) {
      expect(["queued", "needs_you"]).toContain(a.status);
      expect(a.submittedAt).toBeNull();
    }
    const queued = apps.filter((x) => x.a.status === "queued");
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.every((x) => x.a.queueReasons.some((q) => /co-pilot/.test(q)))).toBe(true);
    expect(r.summary.queued + r.summary.needsYou).toBe(apps.length);

    // Answers, events and screenshots are stored.
    const answers = await getDb().select().from(s.applicationAnswers).where(inArray(s.applicationAnswers.applicationId, apps.map((x) => x.a.id)));
    expect(answers.length).toBeGreaterThan(0);
    const filled = await getDb().select().from(s.applicationEvents).where(and(inArray(s.applicationEvents.applicationId, apps.map((x) => x.a.id)), eq(s.applicationEvents.kind, "filled")));
    expect(filled.length).toBeGreaterThan(0);
    const shot = filled[0]!.screenshotPath!;
    expect(shot).toMatch(new RegExp(`^${uid}/[0-9a-f-]+/1\\.png$`));
    expect(await getStorage().get("screenshots", shot)).not.toBeNull();

    const [run] = await getDb().select().from(s.runs).where(eq(s.runs.id, r.runId));
    expect(run!.status).toBe("done");
    expect(run!.summary).toMatchObject({ drafted: r.summary.drafted, submitted: 0 });

    // Free plan quota: a second run drafts nothing new.
    const again = await runStudent(uid, deps);
    expect(again.summary.drafted).toBe(0);
    expect((await appsOf(uid)).length).toBe(apps.length);
  });

  it("full-autopilot run submits eligible ones and never a capped firm", async () => {
    const uid = await userId(ROSA);
    await giveSeasonPass(uid);
    await enableAutopilot(uid, 3);
    await putResume(uid);
    const { deps, ats } = stubDeps();
    const r = await runStudent(uid, deps);
    expect(r.summary.level).toBe(3);
    expect(r.summary.submitted).toBeGreaterThan(0);
    expect(ats.submissions.length).toBe(r.summary.submitted);

    const apps = await appsOf(uid);
    const submitted = apps.filter((x) => x.a.status === "submitted");
    expect(submitted.length).toBe(r.summary.submitted);
    // Never Example Capital (seeded per-cycle cap), and its application waits for Rosa.
    expect(submitted.some((x) => x.firm === "Example Capital")).toBe(false);
    expect(ats.submissions.some((x) => x.url.includes("/example-capital/"))).toBe(false);
    const capped = apps.filter((x) => x.firm === "Example Capital");
    expect(capped.length).toBeGreaterThan(0);
    for (const c of capped) {
      expect(c.a.status).toBe("queued");
      expect(c.a.queueReasons.join(" ")).toMatch(/caps applications/);
    }
    // One per firm per run.
    const firms = submitted.map((x) => x.firm);
    expect(new Set(firms).size).toBe(firms.length);
    // Blocked portals (job ids ending 7 or 8) became "needs you" with plain words.
    for (const x of apps.filter((x) => /[78]$/.test(x.p.requisitionId ?? ""))) {
      expect(x.a.status).toBe("needs_you");
      expect(x.a.needsYouReason).toMatch(/CAPTCHA|make an account/);
    }
    // Each submission is logged with screenshots, the answers and the level.
    for (const x of submitted) {
      expect(x.a.confirmation).toBeTruthy();
      const events = await getDb().select().from(s.applicationEvents).where(eq(s.applicationEvents.applicationId, x.a.id));
      expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(["found", "drafted", "filled", "refilled", "submitted", "confirmation"]));
      const [audit] = await getDb().select().from(s.auditLog).where(and(eq(s.auditLog.target, x.a.id), eq(s.auditLog.action, "application.submit")));
      expect(audit!.payload).toMatchObject({ approvedBy: "autopilot", level: 3 });
      expect(audit!.payload.screenshots.length).toBeGreaterThanOrEqual(2);
      expect(audit!.payload.answers.length).toBeGreaterThan(0);
    }
    // Sent answers land in the answer bank.
    expect((await getDb().select().from(s.answerBank).where(eq(s.answerBank.userId, uid))).length).toBeGreaterThan(0);
  });

  it("a run is idempotent per student and program", async () => {
    const uid = await userId(ROSA);
    const before = (await appsOf(uid)).length;
    const { deps, ats } = stubDeps();
    await runStudent(uid, deps);
    const after = await appsOf(uid);
    // New programs may be drafted, but nothing already handled is opened or submitted again.
    const prevUrls = new Set((await appsOf(uid)).slice(0, before).map((x) => x.p.applyUrl));
    expect(ats.submissions.filter((x) => prevUrls.has(x.url))).toHaveLength(0);
    expect(after.length).toBeGreaterThanOrEqual(before);
  });
});
