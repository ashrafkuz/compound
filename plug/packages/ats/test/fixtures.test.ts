// Adapter tests against saved HTML: pages recorded from the mock ATS (mock-*.html) and hand-written pages modeled on
// each ATS's real markup (real-*.html). Loaded with page.setContent; nothing leaves the machine.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { makeStudent, type FormSchema, type ProfileKey } from "@plug/core";
import { buildFillPlan, detectAts, detectBlockers, getAdapter, SubmitNotAllowedError, type BrowserSession } from "../src/index";
import { fakeAnswers, FIXTURES, RESUME_PDF } from "./helpers";

const html = (f: string) => readFileSync(path.join(FIXTURES, f), "utf8");

let browser: Browser;
let page: Page;
let s: BrowserSession;

beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
});
beforeEach(async () => {
  if (page) await page.context().close();
  page = await (await browser.newContext()).newPage();
  // Fixture pages must never reach the network (relative iframe srcs, canonical links).
  await page.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.fulfill({ status: 204, body: "" })));
  s = { page, close: async () => {} };
});

async function load(file: string) {
  await page.setContent(html(file), { waitUntil: "domcontentloaded" });
}

const byKey = (form: FormSchema, key: ProfileKey) => form.fields.filter((f) => f.profileKey === key);

describe("detectAts", () => {
  it.each([
    ["https://job-boards.greenhouse.io/fictionalholdings/jobs/4012345007", "greenhouse"],
    ["https://boards.greenhouse.io/embed/job_app?for=fictional&token=123", "greenhouse"],
    ["https://jobs.lever.co/fictionallabs/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0/apply", "lever"],
    ["https://jobs.ashbyhq.com/fictionalanalytics/5d6e7f80-91a2-4b3c-8d4e-5f60718293a4/application", "ashby"],
    ["https://fictional.wd5.myworkdayjobs.com/en-US/Careers/job/NY/Intern_R123", "workday"],
    ["https://jobs.smartrecruiters.com/Fictional/7430000000000-intern", "smartrecruiters"],
    ["https://careers-fictional.icims.com/jobs/1234/intern/job", "icims"],
    ["https://fictional.com/careers/job?gh_jid=4012345007", "greenhouse"],
    ["http://localhost:4100/greenhouse/example-capital/jobs/1000", "greenhouse"],
    ["http://127.0.0.1:4100/lever/northgate-partners/1004", "lever"],
    ["http://localhost:4100/ashby/bluefin-advisory/1006", "ashby"],
    ["https://fictional.com/careers", "other"],
  ] as const)("%s -> %s", (url, ats) => {
    expect(detectAts(url)).toBe(ats);
  });

  it.each([
    ["mock-greenhouse-1000.html", "greenhouse"],
    ["mock-lever-1004.html", "lever"],
    ["mock-ashby-1006.html", "ashby"],
    ["real-greenhouse-job-boards.html", "greenhouse"],
    ["real-greenhouse-classic.html", "greenhouse"],
    ["real-lever-apply.html", "lever"],
    ["real-ashby-application.html", "ashby"],
  ] as const)("detects %s from HTML on an unknown host", (file, ats) => {
    expect(detectAts("https://careers.fictional.example/apply", html(file))).toBe(ats);
    expect(getAdapter(ats)!.detect("https://careers.fictional.example/apply", html(file))).toBe(true);
    for (const other of (["greenhouse", "lever", "ashby"] as const).filter((x) => x !== ats)) {
      expect(getAdapter(other)!.detect("https://careers.fictional.example/apply", html(file))).toBe(false);
    }
  });

  it("returns null adapters for ATSs without one yet", () => {
    expect(getAdapter("workday")).toBeNull();
    expect(getAdapter("other")).toBeNull();
  });
});

describe("readForm", () => {
  const STANDARD: Record<string, { ats: "greenhouse" | "lever" | "ashby"; keys: ProfileKey[]; eeo: number; customRequired: number }> = {
    "mock-greenhouse-1000.html": { ats: "greenhouse", keys: ["first_name", "last_name", "email", "phone", "resume", "school", "grad_year", "linkedin", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 5, customRequired: 1 },
    "mock-lever-1004.html": { ats: "lever", keys: ["full_name", "email", "phone", "location", "resume", "linkedin", "github", "website", "school", "grad_date", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 1 },
    "mock-ashby-1006.html": { ats: "ashby", keys: ["full_name", "email", "phone", "resume", "linkedin", "school", "grad_date", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 1 },
    "real-greenhouse-job-boards.html": { ats: "greenhouse", keys: ["first_name", "last_name", "preferred_name", "email", "phone", "resume", "cover_letter", "school", "degree", "grad_year", "linkedin", "website", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 1 },
    "real-greenhouse-classic.html": { ats: "greenhouse", keys: ["first_name", "last_name", "email", "phone", "resume", "school", "grad_date", "linkedin", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 2 },
    "real-lever-apply.html": { ats: "lever", keys: ["full_name", "email", "phone", "location", "resume", "linkedin", "github", "website", "school", "grad_date", "gpa", "how_heard", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 1 },
    "real-ashby-application.html": { ats: "ashby", keys: ["full_name", "email", "phone", "location", "resume", "linkedin", "school", "grad_date", "work_auth_us", "sponsorship_future"], eeo: 4, customRequired: 1 },
  };

  for (const [file, exp] of Object.entries(STANDARD)) {
    it(`${file}: maps standard fields, custom questions and the EEO section`, async () => {
      await load(file);
      const form = await getAdapter(exp.ats)!.readForm(s);
      expect(form.ats).toBe(exp.ats);
      for (const k of exp.keys) {
        const hits = byKey(form, k);
        expect(hits.length, `${k} in ${form.fields.map((f) => `${f.label}=>${f.profileKey}`).join(" | ")}`).toBe(1);
        expect(hits[0]!.confidence, k).toBeGreaterThanOrEqual(0.9);
      }
      const resume = byKey(form, "resume")[0]!;
      expect(resume.kind).toBe("file");
      expect(resume.required).toBe(true);
      expect(resume.label).toMatch(/resume/i);

      const why = form.fields.find((f) => /^Why are you interested in/.test(f.label))!;
      expect(why.profileKey).toBe("custom");
      expect(why.kind).toBe("textarea");
      expect(why.required).toBe(true);
      expect(why.maxLength).toBe(1000);
      expect(form.fields.filter((f) => f.profileKey === "custom" && f.required)).toHaveLength(exp.customRequired);

      const eeo = form.fields.filter((f) => f.section === "eeo");
      expect(eeo).toHaveLength(exp.eeo);
      for (const f of eeo) {
        expect(f.profileKey).toMatch(/^eeo_/);
        expect(f.required).toBe(false);
        expect(f.options?.some((o) => /decline|don't wish|do not want/i.test(o)), f.label).toBe(true);
      }
      const wa = byKey(form, "work_auth_us")[0]!;
      expect(wa.required).toBe(true);
      expect(wa.options).toEqual(["Yes", "No"]);
      // No field is ever the Ashby autofill upload, a password box or a CAPTCHA response.
      expect(form.fields.some((f) => /autofill|captcha|password/i.test(f.label + f.id))).toBe(false);
      // Labels are clean: no required markers left in them.
      expect(form.fields.some((f) => /[*✱]/.test(f.label))).toBe(false);
    });
  }

  it("real Greenhouse board: reads react-select options by opening each combobox", async () => {
    await load("real-greenhouse-job-boards.html");
    const form = await getAdapter("greenhouse")!.readForm(s);
    expect(byKey(form, "school")[0]!.options).toContain("University of California, Berkeley");
    expect(form.fields.find((f) => f.id === "gender")!.options).toEqual(["Male", "Female", "Decline To Self Identify"]);
    expect(await page.locator(".select__menu").count()).toBe(0); // menus closed again
  });

  it("unknown fields go to the LLM form reader and stay below the confidence gate", async () => {
    await load("real-lever-apply.html");
    const form = await getAdapter("lever")!.readForm(s);
    const org = form.fields.find((f) => f.id === "org")!;
    expect(org.profileKey).toBe("custom");
    expect(org.confidence).toBeLessThan(0.9);
    const pronouns = form.fields.find((f) => f.label === "Pronouns")!;
    expect(pronouns.kind).toBe("checkbox");
    expect(pronouns.options).toEqual(["He/him", "She/her", "They/them"]);
  });

  it("an account wall page has no form fields", async () => {
    await load("mock-greenhouse-account-1038.html");
    expect((await getAdapter("greenhouse")!.readForm(s)).fields).toEqual([]);
  });
});

describe("blockers", () => {
  it.each([
    ["mock-greenhouse-1000.html", "greenhouse", []],
    ["mock-lever-1004.html", "lever", []],
    ["mock-ashby-1006.html", "ashby", []],
    ["real-greenhouse-job-boards.html", "greenhouse", []], // invisible reCAPTCHA badge and "risk assessment" prose are not blockers
    ["real-greenhouse-classic.html", "greenhouse", []],
    ["real-lever-apply.html", "lever", []], // invisible hCaptcha
    ["real-ashby-application.html", "ashby", []],
    ["mock-greenhouse-captcha-1027.html", "greenhouse", ["captcha"]],
    ["mock-lever-captcha-1057.html", "lever", ["captcha"]],
    ["mock-ashby-captcha-1017.html", "ashby", ["captcha"]],
    ["mock-greenhouse-account-1038.html", "greenhouse", ["account_wall"]],
    ["mock-lever-assessment-1049.html", "lever", ["assessment"]],
  ] as const)("%s -> %j", async (file, ats, kinds) => {
    await load(file);
    const b = await getAdapter(ats)!.blockers(s);
    expect(b.map((x) => x.kind)).toEqual(kinds);
    for (const x of b) expect(x.message).not.toMatch(/—/);
  });

  it.each([
    ["recaptcha iframe", `<form id="f"><iframe title="reCAPTCHA" src="https://www.google.com/recaptcha/api2/anchor?k=x" width="304" height="78"></iframe></form>`, ["captcha"]],
    ["hcaptcha widget", `<form id="f"><div class="h-captcha" data-sitekey="x" style="width:300px;height:80px"></div></form>`, ["captcha"]],
    ["turnstile", `<form id="f"><div class="cf-turnstile" data-sitekey="x" style="width:300px;height:65px"></div></form>`, ["captcha"]],
    ["hidden recaptcha div", `<form id="f"><div class="g-recaptcha" style="display:none"></div></form>`, []],
    ["login page", `<form id="login"><label>Email<input type="email"></label><label>Password<input type="password"></label><button>Sign in</button></form>`, ["login"]],
    ["candidate account wall", `<main><h1>Create your candidate account to apply</h1><p>You need an account to apply.</p><input type="password"></main>`, ["account_wall"]],
    ["coding test link", `<form id="f"><p>Complete this before applying: <a href="https://app.codesignal.com/test/abc">Start</a></p></form>`, ["assessment"]],
    ["video interview", `<form id="f"><a href="https://app.hirevue.com/interviews/x">Start your video interview</a></form>`, ["video_interview"]],
  ] as const)("%s", async (_name, body, kinds) => {
    await page.setContent(`<!DOCTYPE html><html><body>${body}</body></html>`);
    const b = await detectBlockers(page, ["#f"]);
    expect(b.map((x) => x.kind)).toEqual(kinds);
  });

  it("a page with no recognizable form is unknown_form", async () => {
    await page.setContent(`<!DOCTYPE html><html><body><h1>Careers</h1><p>Nothing to see.</p></body></html>`);
    expect((await getAdapter("lever")!.blockers(s)).map((b) => b.kind)).toEqual(["unknown_form"]);
  });
});

describe("fill", () => {
  const studentAnswers = (form: FormSchema) =>
    fakeAnswers(form, "the firm").map((a) => {
      const f = form.fields.find((x) => x.id === a.fieldId)!;
      return f.profileKey === "how_heard" && f.options?.length ? { ...a, answer: "Career fair" } : a;
    });

  it("real Greenhouse board: fills text, resume, comboboxes and declines EEO", async () => {
    await load("real-greenhouse-job-boards.html");
    const adapter = getAdapter("greenhouse")!;
    const form = await adapter.readForm(s);
    const { plan, missingRequired } = buildFillPlan(form, makeStudent(), studentAnswers(form), RESUME_PDF);
    expect(missingRequired).toEqual([]);
    const res = await adapter.fill(s, plan);
    expect(res.errors).toEqual([]);
    expect(res.missingRequired).toEqual([]);
    expect(await page.inputValue("#first_name")).toBe("Maya");
    expect(await page.inputValue("#preferred_name")).toBe(""); // optional and not set: left alone
    expect(await page.inputValue("#question_31337005")).toBe("3.8"); // required GPA, share mode if_asked
    expect(await page.evaluate(`document.getElementById('resume').files[0].name`)).toBe("Maya_Testwell_Resume.pdf");
    const single = (id: string) => page.locator(`#${id}`).locator("xpath=..").locator(".select__single-value").innerText();
    expect(await single("school--0")).toBe("University of California, Berkeley"); // matched from the resume's school name
    expect(await single("question_31337006")).toBe("Yes");
    expect(await single("question_31337007")).toBe("No");
    expect(await single("gender")).toBe("Decline To Self Identify");
    expect(await single("hispanic_ethnicity")).toBe("Decline To Self Identify");
    expect(await single("veteran_status")).toBe("I don't wish to answer");
    expect(await single("disability_status")).toBe("I do not want to answer");
    const shots = await adapter.screenshot(s);
    expect(shots[0]!.length).toBeGreaterThan(1000);
  });

  it("classic Greenhouse: fills job_application[...] fields and leaves the AI question to the student", async () => {
    await load("real-greenhouse-classic.html");
    const adapter = getAdapter("greenhouse")!;
    const form = await adapter.readForm(s);
    const ai = form.fields.find((f) => /AI tools/.test(f.label))!;
    const { plan, missingRequired } = buildFillPlan(form, makeStudent(), studentAnswers(form), RESUME_PDF);
    expect(missingRequired).toEqual([ai.id]);
    const res = await adapter.fill(s, plan);
    expect(res.errors).toEqual([]);
    expect(res.missingRequired).toEqual([ai.id]);
    expect(await page.inputValue("#job_application_answers_attributes_1_text_value")).toBe("05/2030");
    expect(await page.inputValue("#job_application_answers_attributes_3_text_value")).toBe("3.8"); // GPA field present, shared "if asked"
    expect(await page.inputValue("#job_application_answers_attributes_6_boolean_value")).toBe("1");
    expect(await page.inputValue("#job_application_answers_attributes_7_boolean_value")).toBe("0");
    expect(await page.inputValue("#job_application_answers_attributes_8_boolean_value")).toBe("");
    expect(await page.inputValue("#job_application_gender")).toBe("3");
    expect(await page.inputValue("#job_application_race")).toBe("8");
  });

  it("real Lever: fills name, links, cards (text, dropdown, radios) and EEO selects", async () => {
    await load("real-lever-apply.html");
    const adapter = getAdapter("lever")!;
    const form = await adapter.readForm(s);
    const { plan, missingRequired } = buildFillPlan(form, makeStudent(), studentAnswers(form), RESUME_PDF);
    expect(missingRequired).toEqual([]);
    const res = await adapter.fill(s, plan);
    expect(res.errors).toEqual([]);
    expect(res.missingRequired).toEqual([]);
    expect(await page.inputValue('input[name="name"]')).toBe("Maya Testwell");
    expect(await page.inputValue('input[name="location"]')).toBe("Berkeley, CA");
    expect(await page.inputValue('input[name="urls[LinkedIn]"]')).toBe("https://linkedin.com/in/maya-testwell-synthetic");
    expect(await page.inputValue('select[name="cards[7c1e3b9a-2f4d-4a5b-9c6d-7e8f9a0b1c2d][field4]"]')).toBe("Career fair");
    expect(await page.isChecked('input[name="cards[7c1e3b9a-2f4d-4a5b-9c6d-7e8f9a0b1c2d][field5]"][value="Yes"]')).toBe(true);
    expect(await page.isChecked('input[name="cards[7c1e3b9a-2f4d-4a5b-9c6d-7e8f9a0b1c2d][field6]"][value="No"]')).toBe(true);
    expect(await page.inputValue('select[name="eeo[gender]"]')).toBe("Decline to self-identify");
    expect(await page.inputValue('select[name="eeo[disability]"]')).toBe("I don't wish to answer");
    expect(await page.inputValue('input[name="org"]')).toBe(""); // low-confidence field never filled from the profile
    expect(await page.evaluate(`document.getElementById('resume-upload-input').files.length`)).toBe(1);
  });

  it("real Ashby: fills system fields, clicks yes/no buttons, picks EEO radios", async () => {
    await load("real-ashby-application.html");
    const adapter = getAdapter("ashby")!;
    const form = await adapter.readForm(s);
    const { plan, missingRequired } = buildFillPlan(form, makeStudent(), studentAnswers(form), RESUME_PDF);
    expect(missingRequired).toEqual([]);
    const res = await adapter.fill(s, plan);
    expect(res.errors).toEqual([]);
    expect(res.missingRequired).toEqual([]);
    expect(await page.inputValue("#_systemfield_name")).toBe("Maya Testwell");
    expect(await page.inputValue("#_systemfield_email")).toBe("maya.testwell@berkeley.edu");
    expect(await page.inputValue("#e1e2e3e4-4444-4555-8666-777788889999")).toBe("05/2030");
    const pressed = (forId: string) => page.locator(`label[for="${forId}"]`).locator("xpath=..").locator('button[aria-pressed="true"]').innerText();
    expect(await pressed("a1a2a3a4-6666-4777-8888-9999aaaabbbb")).toBe("Yes");
    expect(await pressed("b1b2b3b4-7777-4888-8999-aaaabbbbcccc")).toBe("No");
    expect(await page.isChecked("#g-2")).toBe(true);
    expect(await page.isChecked("#r-3")).toBe(true);
    expect(await page.isChecked("#v-2")).toBe(true);
    expect(await page.isChecked("#d-2")).toBe(true);
    expect(await page.evaluate(`document.getElementById('_systemfield_resume').files[0].name`)).toBe("Maya_Testwell_Resume.pdf");
  });

  it("mock Ashby (recorded): a student who answers EEO gets their stored answer, the rest declined", async () => {
    await load("mock-ashby-1006.html");
    const adapter = getAdapter("ashby")!;
    const form = await adapter.readForm(s);
    const base = makeStudent();
    const ctx = makeStudent({ eligibility: { ...base.eligibility!, raceEthnicity: ["Asian"], disability: false, eeoAnswerMode: { raceEthnicity: "answer", disability: "answer" } } });
    const { plan } = buildFillPlan(form, ctx, studentAnswers(form), RESUME_PDF);
    const res = await adapter.fill(s, plan);
    expect(res.errors).toEqual([]);
    const checkedLabel = (name: string) => page.evaluate(`(function(){var r=document.querySelector('input[name="${name}"]:checked');return r?document.querySelector('label[for="'+r.id+'"]').textContent:null})()`);
    expect(await checkedLabel("_systemfield_eeoc_race")).toBe("Asian");
    expect(await checkedLabel("_systemfield_eeoc_disability_status")).toBe("No, I do not have a disability");
    expect(await checkedLabel("_systemfield_eeoc_gender")).toBe("Decline to self-identify");
    expect(await checkedLabel("_systemfield_eeoc_veteran_status")).toBe("I don't wish to answer");
  });
});

describe("submit guard on a real ATS host", () => {
  it("refuses to click submit on boards.greenhouse.io and sends nothing", async () => {
    const posts: string[] = [];
    await page.unroute("**/*");
    await page.route("**/*", async (r) => {
      if (r.request().method() !== "GET") posts.push(r.request().url());
      if (r.request().url().startsWith("https://boards.greenhouse.io/")) return r.fulfill({ status: 200, contentType: "text/html", body: html("real-greenhouse-classic.html") });
      return r.fulfill({ status: 204, body: "" });
    });
    const adapter = getAdapter("greenhouse")!;
    await adapter.open(s, "https://boards.greenhouse.io/fictionalpartners/jobs/5550001");
    const form = await adapter.readForm(s);
    expect(form.fields.length).toBeGreaterThan(10);
    await expect(adapter.submit(s)).rejects.toBeInstanceOf(SubmitNotAllowedError);
    expect(posts).toEqual([]);
  });
});
