import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb, resetTestDb, schema as s, seed } from "@plug/db";
import { clearSentEmails, clearSentSms, sendEmail, sendSms, sentEmails, sentSms } from "@plug/email";
import { digestDue, runDigestSchedule, runStudent, sendDigest } from "../src";
import { stubDeps } from "./stubs";
import { enableAutopilot, giveSeasonPass, MAYA, putResume, ROSA, userId } from "./helpers";

// Monday Jan 11 2027, 07:45 in Los Angeles.
const MONDAY_0745_PT = new Date("2027-01-11T15:45:00Z");

describe("digestDue", () => {
  const la = { timezone: "America/Los_Angeles", digestTime: "07:30", frequency: "daily" as const };
  it("is due at or after the digest time in the student's zone, once per local day", () => {
    expect(digestDue(la, new Date("2027-01-11T15:29:00Z")).due).toBe(false); // 07:29 PT
    expect(digestDue(la, new Date("2027-01-11T15:30:00Z"))).toEqual({ due: true, forDate: "2027-01-11" });
    expect(digestDue({ ...la, lastForDate: "2027-01-11" }, new Date("2027-01-11T20:00:00Z")).due).toBe(false);
    // 07:30 UTC on Jan 12 is still Jan 11 at 23:30 in LA, already sent that day.
    expect(digestDue({ ...la, lastForDate: "2027-01-11" }, new Date("2027-01-12T07:30:00Z")).due).toBe(false);
  });
  it("respects other time zones and custom times", () => {
    const ny = { timezone: "America/New_York", digestTime: "08:00", frequency: "daily" as const };
    expect(digestDue(ny, new Date("2027-01-11T12:59:00Z")).due).toBe(false);
    expect(digestDue(ny, new Date("2027-01-11T13:00:00Z")).due).toBe(true);
    expect(digestDue({ ...la, timezone: "Not/AZone" }, MONDAY_0745_PT).due).toBe(true);
  });
  it("sends weekly digests on Mondays only", () => {
    const weekly = { ...la, frequency: "weekly" as const };
    expect(digestDue(weekly, MONDAY_0745_PT).due).toBe(true);
    expect(digestDue(weekly, new Date("2027-01-12T15:45:00Z")).due).toBe(false);
  });
});

describe("sendDigest", () => {
  let rosa: string;
  beforeAll(async () => {
    await resetTestDb();
    await seed(getDb());
    rosa = await userId(ROSA);
    await putResume(rosa);
    await giveSeasonPass(rosa);
    await enableAutopilot(rosa, 3);
    const { deps } = stubDeps();
    await runStudent(rosa, deps);
  });
  afterAll(closeDb);
  beforeEach(() => { clearSentEmails(); clearSentSms(); });

  const deps = { get db() { return getDb(); }, sendEmail, sendSms, now: () => MONDAY_0745_PT };

  it("renders the day's activity and sends it once", async () => {
    // Right after the run, so today's submissions are in the window.
    const today = { ...deps, now: () => new Date() };
    const r1 = await sendDigest(rosa, "2027-01-11", today);
    expect(r1.sent).toBe(true);
    const r2 = await sendDigest(rosa, "2027-01-11", today);
    expect(r2).toEqual({ sent: false, reason: "already_sent" });
    const mail = sentEmails();
    expect(mail).toHaveLength(1);
    const m = mail[0]!;
    expect(m.to).toBe(ROSA);
    expect(m.subject).toMatch(/sent/);
    expect(m.text).toMatch(/Rosa/);
    expect(m.text).toMatch(/Sent/i);
    expect(m.text).toMatch(/unsubscribe/i);
    expect(m.html).not.toMatch(/—/);
    expect(m.text).not.toMatch(/—/);
    const rows = await getDb().select().from(s.digests).where(and(eq(s.digests.userId, rosa), eq(s.digests.channel, "email")));
    expect(rows).toHaveLength(1);
    expect((rows[0]!.payload as any).counts.submitted).toBeGreaterThan(0);
  });

  it("only texts students who opted in", async () => {
    await sendDigest(rosa, "2027-01-12", { ...deps, now: () => new Date("2027-01-12T15:45:00Z") });
    expect(sentSms()).toHaveLength(0);
  });

  it("the schedule sends each due digest once, weekly for free students on Monday", async () => {
    await getDb().delete(s.digests);
    const sent1 = await runDigestSchedule(deps);
    expect(sent1).toContain(rosa);
    expect(sent1).toContain(await userId(MAYA)); // free plan, Monday
    const sent2 = await runDigestSchedule(deps);
    expect(sent2).toHaveLength(0);
    const tuesday = await runDigestSchedule({ ...deps, now: () => new Date("2027-01-12T15:45:00Z") });
    expect(tuesday).toContain(rosa);
    expect(tuesday).not.toContain(await userId(MAYA));
    expect(sentEmails()).toHaveLength(sent1.length + tuesday.length);
  });
});

describe("unsubscribe", () => {
  it("does not send a digest to a student who unsubscribed", async () => {
    const { getDb, schema: s } = await import("@plug/db");
    const { eq } = await import("drizzle-orm");
    const { sendDigest } = await import("../src/digest");
    const [u] = await getDb().select().from(s.users).limit(1);
    await getDb().update(s.preferences).set({ digestChannel: "none" }).where(eq(s.preferences.userId, u!.id));
    const sent: unknown[] = [];
    const r = await sendDigest(u!.id, "2031-01-01", { db: getDb(), sendEmail: async (m: unknown) => { sent.push(m); }, sendSms: async () => {}, now: () => new Date("2031-01-01T16:00:00Z") } as any);
    expect(r).toMatchObject({ sent: false, reason: "unsubscribed" });
    expect(sent).toEqual([]);
  });
});
