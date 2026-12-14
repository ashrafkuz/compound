// End to end against the local mock ATS: open, read, plan, fill, screenshot, submit, confirm, and check what
// the server received. Never touches a real ATS.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { makeStudent, type FormSchema } from "@plug/core";
import { startMockAts, type MockSubmission } from "../../../apps/mock-ats/src/index";
import { buildFillPlan, detectAts, getAdapter, openBrowserSession, type BrowserSession } from "../src/index";
import { fakeAnswers, RESUME_PDF } from "./helpers";

let browser: Browser;
let mock: Awaited<ReturnType<typeof startMockAts>>;

beforeAll(async () => {
  mock = await startMockAts(0);
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
  await mock?.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: "POST" });
});

async function submissions(): Promise<MockSubmission[]> {
  return (await (await fetch(`${mock.url}/__submissions`)).json()) as MockSubmission[];
}

async function withSession<T>(fn: (s: BrowserSession) => Promise<T>): Promise<T> {
  const s = await openBrowserSession({ provider: "local", browser });
  try { return await fn(s); } finally { await s.close(); }
}

const CASES = [
  { ats: "greenhouse" as const, path: "/greenhouse/example-capital/jobs/1000", firm: "Example Capital", decline: "Decline To Self Identify", vetDecline: "I don't wish to answer" },
  { ats: "lever" as const, path: "/lever/northgate-partners/1004", firm: "Northgate Partners", decline: "Decline to self-identify", vetDecline: "Decline to self-identify" },
  { ats: "ashby" as const, path: "/ashby/bluefin-advisory/1006", firm: "Bluefin Advisory", decline: "Decline to self-identify", vetDecline: "I don't wish to answer" },
];

const keyOf = (form: FormSchema, key: string) => form.fields.find((f) => f.profileKey === key);

describe.each(CASES)("$ats apply flow on the mock ATS", (c) => {
  it("reads, fills, screenshots, submits and confirms with EEO declined by default", async () => {
    const url = `${mock.url}${c.path}`;
    expect(detectAts(url)).toBe(c.ats);
    const adapter = getAdapter(c.ats)!;
    await withSession(async (s) => {
      await adapter.open(s, url);
      expect(await adapter.blockers(s)).toEqual([]);
      const form = await adapter.readForm(s);
      expect(form.ats).toBe(c.ats);

      // Standard fields mapped with high confidence, custom questions flagged, EEO in its own section.
      for (const k of ["email", "phone", "resume", "school", "work_auth_us", "sponsorship_future", "linkedin", "gpa", "how_heard", "eeo_gender", "eeo_race", "eeo_veteran", "eeo_disability"]) {
        expect(keyOf(form, k), k).toBeTruthy();
      }
      expect(keyOf(form, "email")!.confidence).toBeGreaterThanOrEqual(0.9);
      expect(keyOf(form, "resume")!.required).toBe(true);
      const why = form.fields.find((f) => /Why are you interested in/.test(f.label))!;
      expect(why.profileKey).toBe("custom");
      expect(why.maxLength).toBe(1000);
      expect(why.required).toBe(true);
      for (const f of form.fields.filter((x) => x.profileKey.startsWith("eeo_"))) expect(f.section).toBe("eeo");
      expect(form.fields.some((f) => f.profileKey === "work_auth_us" && f.options?.includes("Yes"))).toBe(true);

      const ctx = makeStudent();
      const { plan, missingRequired } = buildFillPlan(form, ctx, fakeAnswers(form, c.firm), RESUME_PDF);
      expect(missingRequired).toEqual([]);
      // The form has a GPA field, so a student sharing "if asked" gets it filled.
      expect(plan.values.find((v) => v.fieldId === keyOf(form, "gpa")!.id)).toMatchObject({ value: "3.8" });

      const result = await adapter.fill(s, plan);
      expect(result.errors).toEqual([]);
      expect(result.missingRequired).toEqual([]);
      expect(result.filled.length).toBe(plan.values.length);

      const shots = await adapter.screenshot(s);
      expect(shots.length).toBeGreaterThan(0);
      expect(shots[0]!.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");

      const sub = await adapter.submit(s);
      expect(sub).toEqual({ ok: true });
      const conf = await adapter.readConfirmation(s);
      expect(conf?.kind).toBe("page");
      expect(conf?.text).toMatch(/thank you for applying/i);

      const subs = await submissions();
      expect(subs).toHaveLength(1);
      const v = subs[0]!.values;
      if (c.ats === "greenhouse") {
        expect(v.first_name).toBe("Maya");
        expect(v.last_name).toBe("Testwell");
        expect(v.grad_year).toBe("2030");
        expect(v.eeo_hispanic).toBe(c.decline);
      } else {
        expect(v.full_name).toBe("Maya Testwell");
        expect(v.grad_date).toBe("05/2030");
      }
      expect(v.email).toBe("maya.testwell@berkeley.edu");
      expect(v.phone).toBe("510-555-0100");
      expect(v.school).toBe("UC Berkeley");
      expect(v.linkedin).toBe("https://linkedin.com/in/maya-testwell-synthetic");
      expect(v.gpa).toBe("3.8");
      expect(v.how_heard).toBe("Berkeley career fair");
      expect(v.why_firm).toContain(c.firm);
      // Work authorization from settings: US citizen, no sponsorship.
      expect(v.work_auth).toBe("Yes");
      expect(v.sponsorship).toBe("No");
      // EEO: declined by default, never inferred.
      expect(v.eeo_gender).toBe(c.decline);
      expect(v.eeo_race).toBe(c.decline);
      expect(v.eeo_veteran).toBe(c.vetDecline);
      expect(v.eeo_disability).toMatch(/don't wish|do not want/i);
      // Resume uploaded.
      expect(v.resume).toBe("Maya_Testwell_Resume.pdf");
      const file = subs[0]!.files.find((f) => f.filename === "Maya_Testwell_Resume.pdf")!;
      expect(file.size).toBeGreaterThan(500);
    });
  });

  it("answers EEO only for fields the student chose to answer, and shares GPA when set to always", async () => {
    const adapter = getAdapter(c.ats)!;
    await withSession(async (s) => {
      await adapter.open(s, `${mock.url}${c.path}`);
      const form = await adapter.readForm(s);
      const base = makeStudent();
      const ctx = makeStudent({
        profile: { ...base.profile, gpaShareMode: "always" },
        eligibility: { ...base.eligibility!, gender: "Female", veteran: false, eeoAnswerMode: { gender: "answer", veteran: "answer" } },
      });
      const { plan, missingRequired } = buildFillPlan(form, ctx, fakeAnswers(form, c.firm), RESUME_PDF);
      expect(missingRequired).toEqual([]);
      await adapter.fill(s, plan);
      expect((await adapter.submit(s)).ok).toBe(true);
      const v = (await submissions())[0]!.values;
      expect(v.eeo_gender).toBe("Female");
      expect(v.eeo_veteran).toMatch(/not a (protected )?veteran/);
      expect(v.eeo_race).toBe(c.decline);
      expect(v.gpa).toBe("3.8");
    });
  });

  it("leaves work authorization empty and reports it when the student hasn't set it", async () => {
    const adapter = getAdapter(c.ats)!;
    await withSession(async (s) => {
      await adapter.open(s, `${mock.url}${c.path}`);
      const form = await adapter.readForm(s);
      const ctx = makeStudent({ workAuth: null });
      const { plan, missingRequired } = buildFillPlan(form, ctx, fakeAnswers(form, c.firm), RESUME_PDF);
      const wa = keyOf(form, "work_auth_us")!;
      const sp = keyOf(form, "sponsorship_future")!;
      expect(missingRequired).toEqual(expect.arrayContaining([wa.id, sp.id]));
      expect(plan.values.some((v) => v.fieldId === wa.id || v.fieldId === sp.id)).toBe(false);
      const result = await adapter.fill(s, plan);
      expect(result.missingRequired).toEqual(expect.arrayContaining([wa.id, sp.id]));
    });
  });
});

describe("questions Plug never answers", () => {
  it.each([
    ["greenhouse", "/greenhouse/example-capital/jobs/1013"],
    ["lever", "/lever/northgate-partners/1003"],
    ["ashby", "/ashby/bluefin-advisory/1013"],
  ] as const)("%s: the AI-usage question is left for the student even when an answer is supplied", async (ats, p) => {
    const adapter = getAdapter(ats)!;
    await withSession(async (s) => {
      await adapter.open(s, `${mock.url}${p}`);
      const form = await adapter.readForm(s);
      const ai = form.fields.find((f) => /AI tools/.test(f.label))!;
      expect(ai).toBeTruthy();
      expect(ai.required).toBe(true);
      const answers = fakeAnswers(form);
      expect(answers.some((a) => a.fieldId === ai.id)).toBe(true);
      const { plan, missingRequired } = buildFillPlan(form, makeStudent(), answers, RESUME_PDF);
      expect(missingRequired).toContain(ai.id);
      expect(plan.values.some((v) => v.fieldId === ai.id)).toBe(false);
    });
  });
});

describe("blockers on the mock ATS", () => {
  const boards = { greenhouse: (id: string) => `/greenhouse/example-capital/jobs/${id}`, lever: (id: string) => `/lever/northgate-partners/${id}`, ashby: (id: string) => `/ashby/bluefin-advisory/${id}` };
  for (const ats of ["greenhouse", "lever", "ashby"] as const) {
    it(`${ats}: id ending 7 shows a CAPTCHA, 8 an account wall, 9 an assessment`, async () => {
      const adapter = getAdapter(ats)!;
      await withSession(async (s) => {
        await adapter.open(s, `${mock.url}${boards[ats]("1007")}`);
        const b7 = await adapter.blockers(s);
        expect(b7.map((b) => b.kind)).toEqual(["captcha"]);
        expect(b7[0]!.message).not.toMatch(/—/);

        await adapter.open(s, `${mock.url}${boards[ats]("1008")}`);
        const b8 = await adapter.blockers(s);
        expect(b8.map((b) => b.kind)).toEqual(["account_wall"]);
        expect((await adapter.readForm(s)).fields).toEqual([]);

        await adapter.open(s, `${mock.url}${boards[ats]("1009")}`);
        const b9 = await adapter.blockers(s);
        expect(b9.map((b) => b.kind)).toEqual(["assessment"]);
      });
    });
  }

  it("the server refuses a CAPTCHA page submission without a token (Plug never solves it)", async () => {
    const adapter = getAdapter("greenhouse")!;
    await withSession(async (s) => {
      await adapter.open(s, `${mock.url}/greenhouse/example-capital/jobs/1007`);
      const form = await adapter.readForm(s);
      const { plan } = buildFillPlan(form, makeStudent(), fakeAnswers(form), RESUME_PDF);
      await adapter.fill(s, plan);
      const res = await adapter.submit(s);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/CAPTCHA/);
      expect(await submissions()).toHaveLength(0);
    });
  });
});

describe("submit errors", () => {
  it("reports server-side validation errors instead of claiming success", async () => {
    const adapter = getAdapter("greenhouse")!;
    await withSession(async (s) => {
      await adapter.open(s, `${mock.url}/greenhouse/example-capital/jobs/1001`);
      const form = await adapter.readForm(s);
      // No drafted answers: the "why" question stays empty.
      const { plan, missingRequired } = buildFillPlan(form, makeStudent(), [], RESUME_PDF);
      expect(missingRequired.length).toBeGreaterThan(0);
      const fill = await adapter.fill(s, plan);
      expect(fill.missingRequired.length).toBe(missingRequired.length);
      const res = await adapter.submit(s);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/is required/);
      expect(await adapter.readConfirmation(s)).toBeNull();
      expect(await submissions()).toHaveLength(0);
    });
  });
});
