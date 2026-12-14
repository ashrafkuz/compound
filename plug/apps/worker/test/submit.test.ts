import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { closeDb, getDb, resetTestDb, schema as s, seed, setKillSwitch } from "@plug/db";
import { runStudent, submitApplication } from "../src";
import { acquireSessionLease, releaseSessionLease } from "../src/limiter";
import { StubAts, stubDeps } from "./stubs";
import { MAYA, putResume, ROSA, userId } from "./helpers";

type App = typeof s.applications.$inferSelect;

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
});
afterAll(closeDb);

async function appsWithFirm(uid: string) {
  return getDb().select({ a: s.applications, firm: s.firms.name, url: s.programs.applyUrl }).from(s.applications)
    .innerJoin(s.programs, eq(s.programs.id, s.applications.programId)).innerJoin(s.firms, eq(s.firms.id, s.programs.firmId))
    .where(eq(s.applications.userId, uid));
}

/** Queued, filled applications on clean forms (no captcha/account wall/AI question). */
async function cleanQueued(uid: string) {
  const rows = await appsWithFirm(uid);
  return rows.filter((r) => r.a.status === "queued" && r.a.fillPlan && !/[789]$/.test(r.url) && r.firm !== "Example Capital");
}

async function freshApp(id: string): Promise<App> {
  const [a] = await getDb().select().from(s.applications).where(eq(s.applications.id, id));
  return a!;
}

let mayaQueued: Awaited<ReturnType<typeof cleanQueued>> = [];

describe("submitApplication", () => {
  beforeAll(async () => {
    const uid = await userId(MAYA);
    await putResume(uid);
    const { deps } = stubDeps();
    await runStudent(uid, deps);
    mayaQueued = await cleanQueued(uid);
    expect(mayaQueued.length).toBeGreaterThanOrEqual(3);
  });

  it("two concurrent submits of the same application send exactly one", async () => {
    const ats = new StubAts({ submitDelayMs: 150 });
    const { deps } = stubDeps(ats);
    const app = mayaQueued[0]!.a;
    const [r1, r2] = await Promise.all([
      submitApplication(app.id, deps, { approvedBy: "student" }),
      submitApplication(app.id, deps, { approvedBy: "student" }),
    ]);
    expect(ats.submissions).toHaveLength(1);
    expect([r1.status, r2.status].sort()).toEqual(["already_submitted", "submitted"]);
    const a = await freshApp(app.id);
    expect(a.status).toBe("submitted");
    expect(a.submittedAt).not.toBeNull();
    expect(a.confirmation).toBeTruthy();
    // Every submission is logged with screenshots and an audit row.
    const events = await getDb().select().from(s.applicationEvents).where(eq(s.applicationEvents.applicationId, app.id));
    expect(events.some((e) => e.kind === "submitted")).toBe(true);
    expect(events.some((e) => e.screenshotPath)).toBe(true);
    const audits = await getDb().select().from(s.auditLog).where(and(eq(s.auditLog.target, app.id), eq(s.auditLog.action, "application.submit")));
    expect(audits).toHaveLength(1);
    const approved = (await getDb().execute(sql`select approved_by from applications where id = ${app.id}`)) as unknown as Array<{ approved_by: string }>;
    expect(approved[0]!.approved_by).toBe("student");
    // A third try later is a no-op.
    expect((await submitApplication(app.id, deps, { approvedBy: "student" })).status).toBe("already_submitted");
    expect(ats.submissions).toHaveLength(1);
  });

  it("refuses a second application to the same requisition", async () => {
    const first = mayaQueued[0]!.a; // submitted above
    const other = mayaQueued[1]!.a;
    await getDb().update(s.applications).set({ requisitionKey: first.requisitionKey }).where(eq(s.applications.id, other.id));
    const { deps, ats } = stubDeps();
    const r = await submitApplication(other.id, deps, { approvedBy: "student" });
    expect(r.status).toBe("duplicate");
    expect(ats.submissions).toHaveLength(0);
    expect((await freshApp(other.id)).status).toBe("skipped");
  });

  it("a global kill switch blocks submission", async () => {
    const app = mayaQueued[2]!.a;
    await setKillSwitch(getDb(), "global", "*", true, "test");
    try {
      const { deps, ats } = stubDeps();
      const r = await submitApplication(app.id, deps, { approvedBy: "student" });
      expect(r.status).toBe("queued");
      expect(r.reasons.join(" ")).toMatch(/kill switch/);
      expect(ats.submissions).toHaveLength(0);
      expect(ats.opened).toHaveLength(0);
    } finally {
      await setKillSwitch(getDb(), "global", "*", false, "test");
    }
  });

  it("a kill switch flipped mid-fill stops the click", async () => {
    const app = mayaQueued[2]!.a;
    const ats = new StubAts({ onFill: async () => { await setKillSwitch(getDb(), "ats", "greenhouse", true, "test"); await setKillSwitch(getDb(), "ats", "lever", true, "test"); await setKillSwitch(getDb(), "ats", "ashby", true, "test"); } });
    const { deps } = stubDeps(ats);
    try {
      const r = await submitApplication(app.id, deps, { approvedBy: "student" });
      expect(ats.opened).toHaveLength(1);
      expect(r.status).toBe("queued");
      expect(r.reasons.join(" ")).toMatch(/kill switch \(ats\)/);
      expect(ats.submissions).toHaveLength(0);
    } finally {
      for (const k of ["greenhouse", "lever", "ashby"]) await setKillSwitch(getDb(), "ats", k, false, "test");
    }
  });

  it("refuses to submit anywhere but the mock ATS", async () => {
    const app = mayaQueued[2]!.a;
    const [prog] = await getDb().select().from(s.programs).where(eq(s.programs.id, app.programId));
    await getDb().update(s.programs).set({ applyUrl: "https://boards.greenhouse.io/realfirm/jobs/1234" }).where(eq(s.programs.id, app.programId));
    const { deps, ats } = stubDeps();
    const r = await submitApplication(app.id, deps, { approvedBy: "student" });
    await getDb().update(s.programs).set({ applyUrl: prog!.applyUrl }).where(eq(s.programs.id, app.programId));
    expect(r.status).toBe("failed");
    expect(r.reasons.join(" ")).toMatch(/refusing to submit/);
    expect(ats.submissions).toHaveLength(0);
  });

  it("spaces submissions to the same board by at least 20 seconds", async () => {
    const uid = await userId(MAYA);
    const board = "localhost:4100/test/board";
    await getDb().execute(sql`delete from ats_rate_limits where board_key = ${board}`);
    const { reserveBoardSlot } = await import("../src/limiter");
    const t0 = new Date("2027-01-10T18:00:00Z");
    expect(await reserveBoardSlot(getDb(), board, t0)).toBe(0);
    const wait = await reserveBoardSlot(getDb(), board, new Date(t0.getTime() + 5_000));
    expect(wait).toBeGreaterThanOrEqual(15_000);
    expect(uid).toBeTruthy();
  });

  it("caps live browser sessions at 3 per ATS domain", async () => {
    const now = new Date();
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(await acquireSessionLease(getDb(), "cap.test", `w${i}`, now));
    expect(ids.every(Boolean)).toBe(true);
    expect(await acquireSessionLease(getDb(), "cap.test", "w4", now)).toBeNull();
    await releaseSessionLease(getDb(), ids[0]!);
    expect(await acquireSessionLease(getDb(), "cap.test", "w4", now)).not.toBeNull();
  });
});

describe("capped firms", () => {
  it("autopilot never uses a capped slot; the student must confirm it", async () => {
    const uid = await userId(ROSA);
    await putResume(uid);
    const { enableAutopilot, giveSeasonPass } = await import("./helpers");
    await giveSeasonPass(uid);
    await enableAutopilot(uid, 3);
    const { deps, ats } = stubDeps();
    await runStudent(uid, deps);
    const capped = (await appsWithFirm(uid)).filter((r) => r.firm === "Example Capital" && r.a.fillPlan && !/[789]$/.test(r.url));
    expect(capped.length).toBeGreaterThan(0);
    expect(ats.submissions.some((x) => capped.some((c) => c.url === x.url))).toBe(false);
    const target = capped[0]!.a;
    expect((await freshApp(target.id)).status).toBe("queued");

    const auto = await submitApplication(target.id, deps, { approvedBy: "autopilot" });
    expect(auto.status).toBe("queued");
    expect(auto.reasons.join(" ")).toMatch(/caps applications/);

    const noConfirm = await submitApplication(target.id, deps, { approvedBy: "student" });
    expect(noConfirm.status).toBe("queued");
    expect(noConfirm.reasons.join(" ")).toMatch(/Confirm to use a slot/);
    expect(noConfirm.reasons.join(" ")).not.toMatch(/—/);

    const before = ats.submissions.length;
    const confirmed = await submitApplication(target.id, deps, { approvedBy: "student", confirmCap: true });
    expect(confirmed.status).toBe("submitted");
    expect(ats.submissions.length).toBe(before + 1);
  });
});
