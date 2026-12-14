import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { FakeLlm, hardFilter, loadStudentContextSafe } from "./ctx";
import { closeDb, getDb, loadPrograms, resetTestDb, schema as s, seed, SYNTHETIC_STUDENTS } from "@plug/db";
import { matchStudent, scoreFit } from "../src";
import { DEV, userId } from "./helpers";

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
});
afterAll(closeDb);

describe("matching", () => {
  it("returns no ineligible programs for any of the 5 synthetic students", async () => {
    const now = new Date();
    const all = await loadPrograms(getDb());
    for (const st of SYNTHETIC_STUDENTS) {
      const ctx = (await loadStudentContextSafe(await userId(st.email)))!;
      const results = await matchStudent(getDb(), ctx, { llm: new FakeLlm(), now });
      expect(results.length, st.email).toBeGreaterThan(0);
      for (const r of results) {
        // Independent re-check against the raw rules, not the matcher's own verdict.
        const p = all.find((x) => x.id === r.program.id)!;
        expect(p.status).toBe("live");
        if (p.classYears.length) expect(p.classYears, `${st.email} ${p.title}`).toContain(ctx.profile.classYear);
        if (p.closesAt && !p.rolling) expect(new Date(p.closesAt).getTime()).toBeGreaterThan(now.getTime());
        if (p.workAuthRule === "require_us_person") expect(["us_citizen", "permanent_resident"]).toContain(ctx.workAuth?.status);
        if (p.workAuthRule === "no_sponsorship") expect(ctx.workAuth?.needsSponsorshipNow || ctx.workAuth?.needsSponsorshipFuture).toBe(false);
        if (p.eligibilityGroups.length) expect(ctx.eligibility?.useForMatching).toBe(true);
        expect(hardFilter(ctx, p, { now }).eligible).toBe(true);
        expect(r.fit).toBeGreaterThanOrEqual(0);
        expect(r.fit).toBeLessThanOrEqual(100);
        expect(r.reason).not.toMatch(/—/);
        expect(r.hidden).toBe(r.fit < 40 && !ctx.preferences.showLowFit);
      }
      const stored = await getDb().select().from(s.matches).where(eq(s.matches.userId, ctx.profile.userId));
      expect(stored.length).toBe(results.length);
    }
  });

  it("Dev (F-1, needs future sponsorship, won't relocate from SF) never sees sponsorship-restricted or far-away programs", async () => {
    const ctx = (await loadStudentContextSafe(await userId(DEV)))!;
    const results = await matchStudent(getDb(), ctx, { llm: new FakeLlm() });
    for (const r of results) {
      expect(["any", "unknown"]).toContain(r.program.workAuthRule);
      expect(r.program.locations.some((l) => /San Francisco|Remote/i.test(l))).toBe(true);
      expect(r.program.eligibilityGroups).toEqual([]); // no eligibility data shared
    }
  });

  it("doesn't re-score unchanged pairs (input hash cache)", async () => {
    const ctx = (await loadStudentContextSafe(await userId(DEV)))!;
    const llm = new FakeLlm();
    await matchStudent(getDb(), ctx, { llm });
    expect(llm.calls.filter((c) => c.task === "match.fit")).toHaveLength(0);
    ctx.preferences.industries = ["consulting"]; // goals changed: everything re-scores
    const llm2 = new FakeLlm();
    await matchStudent(getDb(), ctx, { llm: llm2 });
    expect(llm2.calls.filter((c) => c.task === "match.fit").length).toBeGreaterThan(0);
  });

  it("scoreFit gives higher fit to programs that match goals, with a one-sentence Plug-voice reason", async () => {
    const ctx = (await loadStudentContextSafe(await userId(DEV)))!;
    const programs = (await loadPrograms(getDb())).slice(0, 12);
    const scores = await scoreFit(ctx, programs, new FakeLlm());
    expect(scores).toHaveLength(12);
    const swe = programs.find((p) => p.track === "tech_swe" && ctx.preferences.programTypes.includes(p.programType));
    const other = programs.find((p) => p.track === "finance_ib" && !ctx.preferences.programTypes.includes(p.programType));
    if (swe && other) expect(scores.find((x) => x.programId === swe.id)!.fit).toBeGreaterThan(scores.find((x) => x.programId === other.id)!.fit);
    for (const sc of scores) {
      expect(sc.reason.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length).toBeLessThanOrEqual(2);
      expect(sc.reason).not.toMatch(/—|!|unlock|dream job/i);
    }
  });
});
