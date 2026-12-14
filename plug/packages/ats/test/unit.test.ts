// Pure logic: submit guard, rule mapping, LLM form reader (fake), fill plans, Browserbase session creation.
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeLlm, makeStudent, type FormField, type FormSchema } from "@plug/core";
import {
  assertSubmitAllowed, buildFillPlan, declineOption, isAiUsageQuestion, isSubmitAllowed, mapByRules, mapUnknownFields,
  matchOption, MAP_FIELDS_TASK, openBrowserSession, SubmitNotAllowedError,
} from "../src/index";

const ENV_KEYS = ["MOCK_ATS_URL", "PLUG_ENV", "ALLOW_REAL_SUBMISSIONS", "BROWSERBASE_API_KEY", "BROWSERBASE_PROJECT_ID"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("assertSubmitAllowed", () => {
  it("throws for real ATS hosts", () => {
    expect(() => assertSubmitAllowed("https://boards.greenhouse.io/x")).toThrow(SubmitNotAllowedError);
    expect(() => assertSubmitAllowed("https://job-boards.greenhouse.io/x/jobs/1")).toThrow(/not allowed/);
    expect(() => assertSubmitAllowed("https://jobs.lever.co/x/1/apply")).toThrow(SubmitNotAllowedError);
    expect(() => assertSubmitAllowed("https://jobs.ashbyhq.com/x/1/application")).toThrow(SubmitNotAllowedError);
  });
  it("throws for junk and non-http URLs", () => {
    expect(() => assertSubmitAllowed("not a url")).toThrow(SubmitNotAllowedError);
    expect(() => assertSubmitAllowed("about:blank")).toThrow(SubmitNotAllowedError);
    expect(() => assertSubmitAllowed("file:///etc/passwd")).toThrow(SubmitNotAllowedError);
  });
  it("allows the mock ATS and localhost", () => {
    expect(() => assertSubmitAllowed("http://localhost:4100/greenhouse/example-capital/jobs/1000")).not.toThrow();
    expect(() => assertSubmitAllowed("http://127.0.0.1:53211/lever/x/1004/apply")).not.toThrow();
    process.env.MOCK_ATS_URL = "http://mock-ats.internal:4100";
    expect(isSubmitAllowed("http://mock-ats.internal:4100/ashby/x/1/application")).toBe(true);
    expect(isSubmitAllowed("http://mock-ats.internal.evil.example/ashby/x/1/application")).toBe(false);
  });
  it("allows real hosts only in production with ALLOW_REAL_SUBMISSIONS=true", () => {
    process.env.ALLOW_REAL_SUBMISSIONS = "true";
    process.env.PLUG_ENV = "staging";
    expect(isSubmitAllowed("https://boards.greenhouse.io/x")).toBe(false);
    process.env.PLUG_ENV = "production";
    expect(isSubmitAllowed("https://boards.greenhouse.io/x")).toBe(true);
    process.env.ALLOW_REAL_SUBMISSIONS = "false";
    expect(isSubmitAllowed("https://boards.greenhouse.io/x")).toBe(false);
  });
});

describe("mapByRules", () => {
  const m = (label: string, extra: Partial<Parameters<typeof mapByRules>[0]> = {}) =>
    mapByRules({ label, name: "", domId: "", kind: "text", eeo: false, custom: false, ...extra })?.profileKey ?? null;
  it.each([
    ["First Name", "first_name"], ["Legal Last Name", "last_name"], ["Preferred First Name", "preferred_name"], ["Full name", "full_name"],
    ["Email Address", "email"], ["Mobile phone", "phone"], ["LinkedIn Profile", "linkedin"], ["GitHub URL", "github"], ["Portfolio URL", "website"],
    ["Cumulative GPA (if applicable)", "gpa"], ["Expected graduation date (MM/YYYY)", "grad_date"], ["Graduation year", "grad_year"],
    ["School / University", "school"], ["What school do you attend?", "school"], ["Major", "major"], ["Current location", "location"],
    ["Are you legally authorized to work in the US?", "work_auth_us"], ["Will you now or in the future require sponsorship?", "sponsorship_future"],
    ["Do you currently require visa sponsorship?", "sponsorship_now"], ["How did you hear about us?", "how_heard"],
    ["Why are you interested in Example Capital? (max 1000 characters)", "custom"], ["Did you use AI tools to help with this application?", "custom"],
    ["Current company", null], ["Pronouns", null],
  ] as const)("%s -> %s", (label, key) => {
    expect(m(label)).toBe(key);
  });
  it("uses field names first and keeps EEO fields EEO", () => {
    expect(m("Attach", { name: "job_application[resume]", kind: "file" })).toBe("resume");
    expect(m("Name", { name: "_systemfield_name" })).toBe("full_name");
    expect(m("Gender", { eeo: true })).toBe("eeo_gender");
    expect(m("Are you Hispanic/Latino?", { eeo: true })).toBe("eeo_race");
    expect(m("Veteran Status", { name: "eeo[veteran]" })).toBe("eeo_veteran");
    expect(m("Which describes you?", { eeo: true, name: "_systemfield_eeoc_disability_status" })).toBe("eeo_disability");
  });
  it("recognizes AI-usage questions", () => {
    expect(isAiUsageQuestion("Did you use AI tools to help with this application?")).toBe(true);
    expect(isAiUsageQuestion("Have you used ChatGPT or other generative AI to write your answers?")).toBe(true);
    expect(isAiUsageQuestion("Why are you interested in AI research?")).toBe(false);
  });
});

describe("LLM form reader (fake provider)", () => {
  it("maps synonyms with confidence and sends everything else to custom below the gate", async () => {
    const llm = new FakeLlm();
    const out = await mapUnknownFields([
      { id: "a", label: "Surname", kind: "text" },
      { id: "b", label: "Current employer", kind: "text" },
      { id: "c", label: "Tell us something surprising?", kind: "textarea" },
    ], llm);
    expect(out).toEqual([
      { id: "a", profileKey: "last_name", confidence: 0.92 },
      { id: "b", profileKey: "custom", confidence: 0.4 },
      { id: "c", profileKey: "custom", confidence: 0.6 },
    ]);
    expect(llm.calls).toEqual([{ task: MAP_FIELDS_TASK, input: expect.any(Object) }]);
  });
  it("does not call the LLM when nothing is unknown", async () => {
    const llm = new FakeLlm();
    expect(await mapUnknownFields([], llm)).toEqual([]);
    expect(llm.calls).toHaveLength(0);
  });
});

function field(over: Partial<FormField> & Pick<FormField, "id" | "profileKey">): FormField {
  return { label: over.id, kind: "text", required: true, confidence: 0.99, section: "standard", ...over };
}
const form = (fields: FormField[]): FormSchema => ({ ats: "greenhouse", url: "http://localhost:4100/x", fields });
const YN = ["Yes", "No"];

describe("buildFillPlan", () => {
  const value = (r: ReturnType<typeof buildFillPlan>, id: string) => r.plan.values.find((v) => v.fieldId === id)?.value;

  it("work authorization only from settings: visa status is not a yes, null is missing", () => {
    const f = form([
      field({ id: "wa", profileKey: "work_auth_us", kind: "select", options: YN, label: "Are you legally authorized to work in the US?" }),
      field({ id: "sp", profileKey: "sponsorship_future", kind: "select", options: YN, label: "Will you now or in the future require sponsorship?" }),
    ]);
    const visa = makeStudent({ workAuth: { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true } });
    const r1 = buildFillPlan(f, visa, [], null);
    expect(value(r1, "wa")).toBeUndefined();
    expect(value(r1, "sp")).toBe("Yes");
    expect(r1.missingRequired).toEqual(["wa"]);
    const r2 = buildFillPlan(f, makeStudent({ workAuth: null }), [], null);
    expect(r2.missingRequired).toEqual(["wa", "sp"]);
    const pr = makeStudent({ workAuth: { status: "permanent_resident", needsSponsorshipNow: false, needsSponsorshipFuture: false } });
    expect(buildFillPlan(f, pr, [], null).plan.values).toEqual([{ fieldId: "wa", value: "Yes" }, { fieldId: "sp", value: "No" }]);
  });

  it("sponsorship 'now' questions read needsSponsorshipNow", () => {
    const f = form([field({ id: "now", profileKey: "sponsorship_now", kind: "radio", options: YN, label: "Do you currently require sponsorship?" })]);
    const st = makeStudent({ workAuth: { status: "visa", needsSponsorshipNow: true, needsSponsorshipFuture: true } });
    expect(value(buildFillPlan(f, st, [], null), "now")).toBe("Yes");
  });

  it("EEO defaults to the decline option and never infers", () => {
    const opts = ["Male", "Female", "Decline To Self Identify"];
    const f = form([field({ id: "g", profileKey: "eeo_gender", kind: "select", options: opts, required: false, section: "eeo" })]);
    // gender stored but mode not "answer": still declined
    const base = makeStudent();
    const st = makeStudent({ eligibility: { ...base.eligibility!, gender: "Female", eeoAnswerMode: {} } });
    expect(value(buildFillPlan(f, st, [], null), "g")).toBe("Decline To Self Identify");
    expect(value(buildFillPlan(f, makeStudent({ eligibility: null }), [], null), "g")).toBe("Decline To Self Identify");
    // answer mode but nothing stored: decline
    const st2 = makeStudent({ eligibility: { ...base.eligibility!, gender: null, eeoAnswerMode: { gender: "answer" } } });
    expect(value(buildFillPlan(f, st2, [], null), "g")).toBe("Decline To Self Identify");
  });

  it("EEO with no decline option: optional left empty, required reported", () => {
    const opt = form([field({ id: "g", profileKey: "eeo_gender", kind: "select", options: ["Male", "Female"], required: false, section: "eeo" })]);
    expect(buildFillPlan(opt, makeStudent(), [], null)).toEqual({ plan: { values: [] }, missingRequired: [] });
    const req = form([field({ id: "g", profileKey: "eeo_gender", kind: "select", options: ["Male", "Female"], required: true, section: "eeo" })]);
    expect(buildFillPlan(req, makeStudent(), [], null).missingRequired).toEqual(["g"]);
  });

  it("race: multiple stored races pick 'Two or More', a lone Hispanic/Latino question is yes/no", () => {
    const base = makeStudent();
    const st = makeStudent({ eligibility: { ...base.eligibility!, raceEthnicity: ["Asian", "White"], eeoAnswerMode: { raceEthnicity: "answer" } } });
    const f = form([
      field({ id: "race", profileKey: "eeo_race", kind: "select", label: "Race", options: ["Asian", "White", "Two or More Races", "Decline To Self Identify"], required: false }),
      field({ id: "hisp", profileKey: "eeo_race", kind: "select", label: "Are you Hispanic/Latino?", options: ["Yes", "No", "Decline To Self Identify"], required: false }),
    ]);
    const r = buildFillPlan(f, st, [], null);
    expect(value(r, "race")).toBe("Two or More Races");
    expect(value(r, "hisp")).toBe("No");
  });

  it("GPA by share mode", () => {
    const optional = form([field({ id: "gpa", profileKey: "gpa", required: false })]);
    const required = form([field({ id: "gpa", profileKey: "gpa", required: true })]);
    const st = (mode: "always" | "if_asked" | "never") => makeStudent({ profile: { ...makeStudent().profile, gpaShareMode: mode } });
    expect(value(buildFillPlan(optional, st("always"), [], null), "gpa")).toBe("3.8");
    expect(value(buildFillPlan(optional, st("if_asked"), [], null), "gpa")).toBe("3.8");
    expect(value(buildFillPlan(required, st("if_asked"), [], null), "gpa")).toBe("3.8");
    const never = buildFillPlan(required, st("never"), [], null);
    expect(value(never, "gpa")).toBeUndefined();
    expect(never.missingRequired).toEqual(["gpa"]);
  });

  it("names, grad date formats, resume path, links, and drafted answers", () => {
    const f = form([
      field({ id: "fn", profileKey: "first_name" }), field({ id: "ln", profileKey: "last_name" }), field({ id: "full", profileKey: "full_name" }),
      field({ id: "gd1", profileKey: "grad_date", label: "Graduation date (MM/YYYY)" }), field({ id: "gd2", profileKey: "grad_date", label: "Graduation date" }),
      field({ id: "gd3", profileKey: "grad_date", kind: "date", label: "Graduation" }), field({ id: "gy", profileKey: "grad_year" }),
      field({ id: "res", profileKey: "resume", kind: "file" }), field({ id: "gh", profileKey: "github", required: false }),
      field({ id: "why", profileKey: "custom", kind: "textarea", maxLength: 50, section: "custom" }),
      field({ id: "heard", profileKey: "how_heard", kind: "select", options: ["Career fair", "Friend"], section: "custom" }),
    ]);
    const r = buildFillPlan(f, makeStudent(), [{ fieldId: "why", answer: "x".repeat(51) }, { fieldId: "heard", answer: "career fair" }], "/tmp/resumes/Maya_Testwell_Resume.pdf");
    expect(value(r, "fn")).toBe("Maya");
    expect(value(r, "full")).toBe("Maya Testwell");
    expect(value(r, "gd1")).toBe("05/2030");
    expect(value(r, "gd2")).toBe("May 2030");
    expect(value(r, "gd3")).toBe("2030-05-01");
    expect(value(r, "gy")).toBe("2030");
    expect(r.plan.values.find((v) => v.fieldId === "res")).toEqual({ fieldId: "res", value: "Maya_Testwell_Resume.pdf", filePath: "/tmp/resumes/Maya_Testwell_Resume.pdf" });
    expect(value(r, "gh")).toBeUndefined();
    expect(value(r, "heard")).toBe("Career fair");
    // an over-long drafted answer is never truncated: it is reported instead
    expect(r.missingRequired).toEqual(["why"]);
    // no resume on file: required resume is missing
    expect(buildFillPlan(f, makeStudent(), [], null).missingRequired).toContain("res");
  });

  it("never fills low-confidence fields from the profile and never answers AI-usage questions", () => {
    const f = form([
      field({ id: "guess", profileKey: "email", confidence: 0.6, label: "Contact" }),
      field({ id: "ai", profileKey: "custom", kind: "select", options: YN, label: "Did you use AI tools to help with this application?", section: "custom" }),
    ]);
    const r = buildFillPlan(f, makeStudent(), [{ fieldId: "ai", answer: "No" }], null);
    expect(r.plan.values).toEqual([]);
    expect(r.missingRequired).toEqual(["guess", "ai"]);
    expect(buildFillPlan(f, makeStudent(), [{ fieldId: "guess", answer: "maya.testwell@berkeley.edu" }], null).plan.values).toEqual([{ fieldId: "guess", value: "maya.testwell@berkeley.edu" }]);
  });

  it("matchOption and declineOption", () => {
    expect(matchOption(["Yes", "No"], "yes")).toBe("Yes");
    expect(matchOption(["Bachelor's Degree", "BA/BS"], "BA")).toBe("BA/BS");
    expect(matchOption(["Bachelor's Degree"], "BA")).toBeNull();
    expect(matchOption(["Asian (Not Hispanic or Latino)", "White (Not Hispanic or Latino)"], "Asian")).toBe("Asian (Not Hispanic or Latino)");
    expect(declineOption(["Male", "Female", "I don't wish to answer"])).toBe("I don't wish to answer");
    expect(declineOption(["Yes", "No"])).toBeNull();
  });
});

describe("openBrowserSession (Browserbase)", () => {
  it("creates a session via the REST API with the project id and API key header", async () => {
    process.env.BROWSERBASE_API_KEY = "bb_test_key";
    process.env.BROWSERBASE_PROJECT_ID = "proj_123";
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "sess_1", connectUrl: "ws://127.0.0.1:9/never" }), { status: 201 }));
    await expect(openBrowserSession({ provider: "browserbase", fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.browserbase.com/v1/sessions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-BB-API-Key"]).toBe("bb_test_key");
    expect(JSON.parse(String(init.body))).toEqual({ projectId: "proj_123" });
  });
  it("surfaces API errors and refuses without credentials", async () => {
    process.env.BROWSERBASE_API_KEY = "bb_test_key";
    process.env.BROWSERBASE_PROJECT_ID = "proj_123";
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 401 }));
    await expect(openBrowserSession({ provider: "browserbase", fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toThrow(/401/);
    delete process.env.BROWSERBASE_API_KEY;
    await expect(openBrowserSession({ provider: "browserbase" })).rejects.toThrow(/BROWSERBASE_API_KEY/);
  });
});
