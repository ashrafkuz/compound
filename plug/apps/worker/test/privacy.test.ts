import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { closeDb, getDb, getStorage, resetTestDb, schema as s, seed } from "@plug/db";
import { deleteUserData, runRetention, runStudent, updateVoice } from "../src";
import { stubDeps } from "./stubs";
import { enableAutopilot, giveSeasonPass, MAYA, putResume, ROSA, userId } from "./helpers";

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
});
afterAll(closeDb);

async function userTables(): Promise<string[]> {
  const rows = (await getDb().execute(sql`select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'user_id' and table_name <> 'deletion_requests'`)) as unknown as Array<{ table_name: string }>;
  return rows.map((r) => r.table_name);
}

async function rowsFor(uid: string) {
  const out: Record<string, number> = {};
  for (const t of await userTables()) {
    const r = (await getDb().execute(sql`select count(*)::int as n from ${sql.identifier(t)} where user_id = ${uid}`)) as unknown as Array<{ n: number }>;
    if (r[0]!.n) out[t] = r[0]!.n;
  }
  return out;
}

async function blobsUnder(uid: string) {
  const r = (await getDb().execute(sql`select bucket, path from blobs where path like ${uid + "/%"}`)) as unknown as Array<{ bucket: string; path: string }>;
  return r;
}

describe("deleteUserData", () => {
  it("removes every row and file for the student and nothing of anyone else's", async () => {
    const rosa = await userId(ROSA);
    const maya = await userId(MAYA);
    for (const uid of [rosa, maya]) await putResume(uid);
    await giveSeasonPass(rosa);
    await enableAutopilot(rosa, 3);
    await runStudent(rosa, stubDeps().deps);
    await runStudent(maya, stubDeps().deps);
    await getStorage().put("inbound", `${rosa}/fwd-1.eml`, Buffer.from("Subject: Interview invite"), "message/rfc822");
    await getDb().insert(s.inboundEmails).values({ userId: rosa, subject: "Interview invite", rawPath: `${rosa}/fwd-1.eml` });
    await getStorage().put("exports", `${rosa}/export.zip`, Buffer.from("zip"), "application/zip");
    await getDb().insert(s.deletionRequests).values({ userId: rosa, email: ROSA });

    const before = await rowsFor(rosa);
    expect(Object.keys(before).length).toBeGreaterThan(5);
    expect((await blobsUnder(rosa)).length).toBeGreaterThan(3);
    const mayaBefore = await rowsFor(maya);
    const mayaBlobs = (await blobsUnder(maya)).length;
    expect(mayaBlobs).toBeGreaterThan(0);

    const r = await deleteUserData(rosa);
    expect(r.deleted).toBe(true);
    expect(r.files).toBeGreaterThan(0);

    expect(await rowsFor(rosa)).toEqual({});
    expect(await blobsUnder(rosa)).toEqual([]);
    expect(await getDb().select().from(s.users).where(eq(s.users.id, rosa))).toHaveLength(0);
    const audits = (await getDb().execute(sql`select count(*)::int as n from audit_log where actor = ${"user:" + rosa} or target = ${rosa}`)) as unknown as Array<{ n: number }>;
    expect(audits[0]!.n).toBe(0);
    const [req] = await getDb().select().from(s.deletionRequests).where(eq(s.deletionRequests.userId, rosa));
    expect(req!.completedAt).not.toBeNull();

    expect(await rowsFor(maya)).toEqual(mayaBefore);
    expect((await blobsUnder(maya)).length).toBe(mayaBlobs);
    // Catalog data is shared and stays.
    expect((await getDb().select().from(s.programs)).length).toBeGreaterThan(0);

    // Running it again is harmless.
    expect((await deleteUserData(rosa)).deleted).toBe(false);
  });
});

describe("runRetention", () => {
  it("expires old screenshots, raw inbound mail and operational logs, and keeps the rest", async () => {
    const maya = await userId(MAYA);
    const now = new Date();
    const old = new Date(now.getTime() - 400 * 86_400_000).toISOString();
    const [app] = await getDb().select().from(s.applications).where(eq(s.applications.userId, maya));
    await getStorage().put("screenshots", `${maya}/old/1.png`, Buffer.from("png"), "image/png");
    await getDb().insert(s.applicationEvents).values({ applicationId: app!.id, kind: "submitted", screenshotPath: `${maya}/old/1.png`, payload: { screenshots: [`${maya}/old/1.png`] }, createdAt: old });
    await getStorage().put("inbound", `${maya}/old.eml`, Buffer.from("old"), "message/rfc822");
    await getDb().insert(s.inboundEmails).values({ userId: maya, subject: "old", rawPath: `${maya}/old.eml`, bodyText: "old body", receivedAt: old });
    await getDb().insert(s.inboundEmails).values({ userId: maya, subject: "fresh", bodyText: "fresh body" });
    await getDb().insert(s.auditLog).values([
      { actor: "system", action: "application.submit_blocked", target: app!.id, createdAt: old },
      { actor: "system", action: "application.submit", target: app!.id, createdAt: old },
    ]);

    const r = await runRetention({ now: () => now });
    expect(r.screenshots).toBeGreaterThanOrEqual(1);
    expect(r.inbound).toBeGreaterThanOrEqual(1);
    expect(r.logs).toBeGreaterThanOrEqual(1);
    expect(await getStorage().get("screenshots", `${maya}/old/1.png`)).toBeNull();
    expect(await getStorage().get("inbound", `${maya}/old.eml`)).toBeNull();
    const ev = await getDb().select().from(s.applicationEvents).where(and(eq(s.applicationEvents.applicationId, app!.id), eq(s.applicationEvents.createdAt, old)));
    expect(ev[0]!.screenshotPath).toBeNull();
    expect(ev[0]!.payload.screenshotsExpired).toBe(true);
    const inbound = await getDb().select().from(s.inboundEmails).where(eq(s.inboundEmails.userId, maya));
    expect(inbound.find((i) => i.subject === "old")!.bodyText).toBeNull();
    expect(inbound.find((i) => i.subject === "fresh")!.bodyText).toBe("fresh body");
    const audits = await getDb().select().from(s.auditLog).where(eq(s.auditLog.target, app!.id));
    expect(audits.some((a) => a.action === "application.submit" && Date.parse(a.createdAt) === Date.parse(old))).toBe(true);
    expect(audits.some((a) => a.action === "application.submit_blocked" && Date.parse(a.createdAt) === Date.parse(old))).toBe(false);
    // Recent screenshots from the run are kept.
    expect((await blobsUnder(maya)).some((b) => b.bucket === "screenshots")).toBe(true);
  });
});

describe("updateVoice", () => {
  it("learns from the student's edits once and is a no-op without new edits", async () => {
    const maya = await userId(MAYA);
    const learned: Array<{ before: string; after: string }> = [];
    const voice = {
      buildVoiceProfile: () => ({ v: "base" }) as any,
      learnFromEdits: (p: any, edits: Array<{ before: string; after: string }>) => { learned.push(...edits); return { ...p, learned: edits.length }; },
    };
    const [ans] = await getDb().select({ a: s.applicationAnswers }).from(s.applicationAnswers)
      .innerJoin(s.applications, eq(s.applications.id, s.applicationAnswers.applicationId)).where(eq(s.applications.userId, maya));
    const later = new Date(Date.now() + 60_000);
    await getDb().update(s.applicationAnswers).set({ edited: true, originalAnswer: ans!.a.answer, answer: "I like how small teams ship fast.", updatedAt: later.toISOString() }).where(eq(s.applicationAnswers.id, ans!.a.id));

    const r1 = await updateVoice(maya, { db: getDb(), now: () => new Date(later.getTime() + 1_000), voice });
    expect(r1).toMatchObject({ updated: true, edits: 1, version: 1 });
    expect(learned[0]!.after).toBe("I like how small teams ship fast.");
    const r2 = await updateVoice(maya, { db: getDb(), now: () => new Date(later.getTime() + 60_000), voice });
    expect(r2.updated).toBe(false);
  });
});
