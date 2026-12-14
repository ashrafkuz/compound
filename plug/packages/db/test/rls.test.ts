import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb, withUser } from "../src/client";
import { resetTestDb } from "../src/testing";
import { seed, SYNTHETIC_STUDENTS } from "../src/seed";
import { loadStudentContext } from "../src/repo";
import * as s from "../src/schema";

let maya: string, dev: string, admin: string;

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
  const users = await getDb().select().from(s.users);
  maya = users.find((u) => u.email === SYNTHETIC_STUDENTS[0]!.email)!.id;
  dev = users.find((u) => u.email === SYNTHETIC_STUDENTS[1]!.email)!.id;
  admin = users.find((u) => u.role === "admin")!.id;
});
afterAll(closeDb);

describe("seed", () => {
  it("has 5 students, 20 firms, 60 programs", async () => {
    const [{ c: users }] = (await getDb().execute(sql`select count(*)::int c from users`)) as any;
    const [{ c: firms }] = (await getDb().execute(sql`select count(*)::int c from firms`)) as any;
    const [{ c: programs }] = (await getDb().execute(sql`select count(*)::int c from programs`)) as any;
    expect([users, firms, programs]).toEqual([5, 20, 60]);
  });
});

describe("row-level security", () => {
  it("a student sees only their own profile, resume and preferences", async () => {
    await withUser(maya, async (tx) => {
      const profiles = await tx.select().from(s.studentProfiles);
      expect(profiles.map((p) => p.userId)).toEqual([maya]);
      expect((await tx.select().from(s.resumes)).every((r) => r.userId === maya)).toBe(true);
      expect((await tx.select().from(s.preferences)).length).toBe(1);
      expect((await tx.select().from(s.users)).map((u) => u.id)).toEqual([maya]);
    });
  });

  it("a student can't read another student's rows by id", async () => {
    await withUser(maya, async (tx) => {
      expect(await tx.select().from(s.studentProfiles).where(eq(s.studentProfiles.userId, dev))).toEqual([]);
      expect(await tx.select().from(s.workAuthorization).where(eq(s.workAuthorization.userId, dev))).toEqual([]);
      expect(await tx.select().from(s.writingSamples).where(eq(s.writingSamples.userId, dev))).toEqual([]);
    });
  });

  it("a student can't write rows for another student", async () => {
    const err = await withUser(maya, (tx) => tx.insert(s.writingSamples).values({ userId: dev, text: "x" })).catch((e) => e);
    expect(String(err?.cause?.message ?? err)).toMatch(/row-level security/);
    const res = await withUser(maya, (tx) => tx.update(s.preferences).set({ autopilotLevel: 3 }).where(eq(s.preferences.userId, dev)).returning());
    expect(res).toEqual([]);
  });

  it("students can't read admin tables or draft programs", async () => {
    await withUser(maya, async (tx) => {
      expect(await tx.select().from(s.auditLog)).toEqual([]);
      expect(await tx.select().from(s.authTokens)).toEqual([]);
      const progs = await tx.select().from(s.programs);
      expect(progs.length).toBeGreaterThan(0);
      expect(progs.every((p) => p.status !== "draft")).toBe(true);
    });
  });

  it("admins can read everyone", async () => {
    await withUser(admin, async (tx) => {
      expect((await tx.select().from(s.studentProfiles)).length).toBe(5);
    });
  });

  it("sensitive fields are stored encrypted", async () => {
    const rows = await getDb().select().from(s.eligibilityPrivate);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.dataEnc).toMatch(/^v1:/);
    const ctx = await loadStudentContext(getDb(), maya);
    expect(ctx?.eligibility?.firstGen).toBe(true);
    expect(ctx?.workAuth?.status).toBe("us_citizen");
  });
});
