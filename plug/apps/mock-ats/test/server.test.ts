// Mock ATS server: listing APIs in the real public formats, apply pages, validation, submissions store.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { allJobs, buildForm, getJob, jobFeatures, startMockAts, type MockSubmission } from "../src/index";
import { parseBody } from "../src/multipart";

let mock: Awaited<ReturnType<typeof startMockAts>>;
beforeAll(async () => { mock = await startMockAts(0); });
afterAll(async () => { await mock.close(); });
beforeEach(async () => { await fetch(`${mock.url}/__reset`, { method: "POST" }); });

const get = (p: string) => fetch(`${mock.url}${p}`, { redirect: "manual" });

describe("catalog", () => {
  it("mirrors the seed: 20 firms, 60 jobs with ids 1000-1059, ATS rotating greenhouse/lever/ashby", () => {
    const jobs = allJobs();
    expect(jobs).toHaveLength(60);
    expect(jobs[0]!.id).toBe("1000");
    expect(jobs[59]!.id).toBe("1059");
    expect(jobs.slice(0, 9).map((j) => `${j.firm.slug}:${j.ats}`)).toEqual([
      "example-capital:greenhouse", "example-capital:greenhouse", "example-capital:greenhouse",
      "northgate-partners:lever", "northgate-partners:lever", "northgate-partners:lever",
      "bluefin-advisory:ashby", "bluefin-advisory:ashby", "bluefin-advisory:ashby",
    ]);
    // Same title formula as packages/db/src/seed.ts
    expect(jobs[0]!.title).toBe("Sophomore Early Insight (IB)");
    expect(jobs[4]!.title).toBe("Early Insight Fellowship (CONSULTING)");
  });
  it("blocker ids and AI question are deterministic", () => {
    expect(jobFeatures("1007")).toMatchObject({ captcha: true, accountWall: false, assessment: false });
    expect(jobFeatures("1038")).toMatchObject({ accountWall: true });
    expect(jobFeatures("1049")).toMatchObject({ assessment: true });
    expect(jobFeatures("1033").aiQuestion).toBe(true);
    expect(jobFeatures("1000").aiQuestion).toBe(false);
    expect(getJob("lever", "unknown-board", "abc")).toBeNull();
  });
});

describe("listing APIs", () => {
  it("Greenhouse /v1/boards/:board/jobs?content=true", async () => {
    const res = await get("/greenhouse/v1/boards/example-capital/jobs?content=true");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { jobs: Array<Record<string, any>>; meta: { total: number } };
    expect(body.meta.total).toBe(3);
    const j = body.jobs[0]!;
    expect(Object.keys(j)).toEqual(expect.arrayContaining(["absolute_url", "data_compliance", "internal_job_id", "location", "metadata", "id", "updated_at", "requisition_id", "title", "company_name", "first_published", "content", "departments", "offices"]));
    expect(j.id).toBe(1000);
    expect(j.absolute_url).toBe(`${mock.url}/greenhouse/example-capital/jobs/1000`);
    expect(j.location).toEqual({ name: "New York, NY" });
    expect(j.content).toMatch(/^&lt;p&gt;/); // HTML-escaped like the real API
    expect(j.updated_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d-00:00$/);
    const noContent = (await (await get("/greenhouse/v1/boards/example-capital/jobs")).json()) as { jobs: Array<Record<string, unknown>> };
    expect(noContent.jobs[0]!.content).toBeUndefined();
    expect((await get("/greenhouse/v1/boards/example-capital/jobs/1001")).status).toBe(200);
    expect((await get("/greenhouse/v1/boards/northgate-partners/jobs")).status).toBe(404); // a Lever firm
  });
  it("Lever /v0/postings/:company?mode=json", async () => {
    const body = (await (await get("/lever/v0/postings/northgate-partners?mode=json")).json()) as Array<Record<string, any>>;
    expect(body.map((p) => p.id)).toEqual(["1003", "1004", "1005"]);
    const p = body[1]!;
    expect(Object.keys(p)).toEqual(expect.arrayContaining(["id", "text", "categories", "description", "descriptionPlain", "lists", "additional", "hostedUrl", "applyUrl", "createdAt", "workplaceType"]));
    expect(p.categories).toMatchObject({ commitment: "Internship", location: expect.any(String), team: expect.any(String) });
    expect(p.hostedUrl).toBe(`${mock.url}/lever/northgate-partners/1004`);
    expect(p.applyUrl).toBe(`${mock.url}/lever/northgate-partners/1004/apply`);
    expect(typeof p.createdAt).toBe("number");
    const limited = (await (await get("/lever/v0/postings/northgate-partners?mode=json&skip=1&limit=1")).json()) as unknown[];
    expect(limited).toHaveLength(1);
    expect((await get("/lever/v0/postings/nope?mode=json")).status).toBe(404);
  });
  it("Ashby /posting-api/job-board/:board", async () => {
    const body = (await (await get("/ashby/posting-api/job-board/bluefin-advisory?includeCompensation=true")).json()) as { apiVersion: string; jobs: Array<Record<string, any>> };
    expect(body.apiVersion).toBe("1");
    expect(body.jobs).toHaveLength(3);
    const j = body.jobs[0]!;
    expect(j.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(Object.keys(j)).toEqual(expect.arrayContaining(["title", "department", "team", "employmentType", "location", "secondaryLocations", "publishedAt", "isListed", "isRemote", "address", "jobUrl", "applyUrl", "descriptionHtml", "descriptionPlain", "compensation"]));
    expect(j.jobUrl).toBe(`${mock.url}/ashby/bluefin-advisory/1006`);
    expect(j.applyUrl).toBe(`${mock.url}/ashby/bluefin-advisory/1006/application`);
    expect(j.employmentType).toBe("Intern");
  });
});

describe("apply pages", () => {
  it.each([
    ["/greenhouse/example-capital/jobs/1000", 'id="application-form"'],
    ["/lever/northgate-partners/1004", 'name="cards['],
    ["/lever/northgate-partners/1004/apply", 'name="urls[LinkedIn]"'],
    ["/ashby/bluefin-advisory/1006", "_systemfield_email"],
    ["/ashby/bluefin-advisory/1006/application", "ashby-application-form-container"],
  ])("%s renders", async (p, marker) => {
    const res = await get(p);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(marker);
    expect(html).toContain("Why are you interested in");
    expect(html).toContain("How did you hear about us?");
    expect(html).toContain("Are you legally authorized to work in the US?");
    expect(html).toContain("Will you now or in the future require sponsorship?");
    expect(html).not.toContain("—");
  });
  it("blocker pages", async () => {
    expect(await (await get("/greenhouse/saltmarsh-asset-management/jobs/1027")).text()).toContain('class="g-recaptcha"');
    expect(await (await get("/lever/oakline-scholars-foundation/1057")).text()).toContain('class="h-captcha"');
    expect(await (await get("/ashby/meridian-strategy-group/1017")).text()).toContain('class="cf-turnstile"');
    const wall = await (await get("/greenhouse/brightwater-analytics/jobs/1038")).text();
    expect(wall).toContain("Sign in to apply");
    expect(wall).not.toContain(`id="application-form"`);
    expect(await (await get("/lever/kestrel-data/1049")).text()).toContain('class="assessment-link"');
    expect(await (await get("/ashby/quarry-hill-bank/1033")).text()).toContain("Did you use AI tools to help with this application?");
  });
  it("404s for unknown paths and non-numeric ids", async () => {
    expect((await get("/greenhouse/example-capital/jobs/abc")).status).toBe(404);
    expect((await get("/nope")).status).toBe(404);
  });
});

function multipart(fields: Record<string, string>, file?: { name: string; filename: string; data: Buffer }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append(file.name, new Blob([new Uint8Array(file.data)], { type: "application/pdf" }), file.filename);
  return fd;
}

describe("submissions", () => {
  const job = getJob("greenhouse", "example-capital", "1000")!;
  const form = buildForm(job);
  const valid = () => {
    const v: Record<string, string> = {};
    for (const f of form.fields) {
      if (f.kind === "file") continue;
      if (f.options) v[f.name] = f.options[0]!.value;
      else if (f.required) v[f.name] = f.kind === "email" ? "maya.testwell@berkeley.edu" : "x";
    }
    return v;
  };

  it("stores a valid multipart submission with file name and size and redirects to a confirmation", async () => {
    const res = await fetch(`${mock.url}/greenhouse/example-capital/jobs/1000`, {
      method: "POST", redirect: "manual",
      body: multipart(valid(), { name: "resume", filename: "Maya_Testwell_Resume.pdf", data: Buffer.from("%PDF-1.4 synthetic") }),
    });
    expect(res.status).toBe(303);
    const loc = res.headers.get("location")!;
    expect(loc).toMatch(/^\/greenhouse\/example-capital\/jobs\/1000\/confirmation\?submission=sub_greenhouse_1000_\d+$/);
    const conf = await (await get(loc)).text();
    expect(conf).toContain("Thank you for applying");
    const subs = (await (await get("/__submissions")).json()) as MockSubmission[];
    expect(subs).toHaveLength(1);
    expect(subs[0]!.files).toEqual([{ field: "resume", filename: "Maya_Testwell_Resume.pdf", size: 18, contentType: "application/pdf" }]);
    expect(subs[0]!.values.resume).toBe("Maya_Testwell_Resume.pdf");
    expect(subs[0]!.values.eeo_gender).toBe("Male"); // option value "1" normalized to its label
    expect(subs[0]!.values.work_auth).toBe("Yes");
    await fetch(`${mock.url}/__reset`, { method: "POST" });
    expect(await (await get("/__submissions")).json()).toEqual([]);
  });

  it("rejects missing required fields, missing resume and over-long answers with a 422 form", async () => {
    const v = valid();
    const why = form.fields.find((f) => f.key === "why_firm")!;
    v[why.name] = "a".repeat(1001);
    delete v.email;
    const res = await fetch(`${mock.url}/greenhouse/example-capital/jobs/1000`, { method: "POST", body: multipart(v) });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain("Email is required.");
    expect(html).toContain("Resume/CV is required.");
    expect(html).toContain("must be 1000 characters or fewer");
    expect(await (await get("/__submissions")).json()).toEqual([]);
    expect(((await (await get("/__rejected")).json()) as unknown[]).length).toBe(1);
  });

  it("requires a CAPTCHA token on CAPTCHA jobs and refuses posts behind the account wall", async () => {
    const cjob = getJob("greenhouse", "saltmarsh-asset-management", "1027")!;
    const cform = buildForm(cjob);
    const v: Record<string, string> = {};
    for (const f of cform.fields) if (f.kind !== "file") v[f.name] = f.options ? f.options[0]!.value : f.kind === "email" ? "a@b.co" : "x";
    const res = await fetch(`${mock.url}/greenhouse/saltmarsh-asset-management/jobs/1027`, { method: "POST", body: multipart(v, { name: "resume", filename: "r.pdf", data: Buffer.from("x") }) });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("Please complete the CAPTCHA.");
    const wall = await fetch(`${mock.url}/greenhouse/brightwater-analytics/jobs/1038`, { method: "POST", body: multipart({}) });
    expect(wall.status).toBe(403);
  });

  it("Lever and Ashby post to their own endpoints and confirm", async () => {
    for (const [ats, board, id, post] of [["lever", "northgate-partners", "1004", "/apply"], ["ashby", "bluefin-advisory", "1006", "/application"]] as const) {
      const f = buildForm(getJob(ats, board, id)!);
      const v: Record<string, string> = {};
      const fileField = f.fields.find((x) => x.kind === "file")!;
      for (const x of f.fields) if (x.kind !== "file" && x.required) v[x.name] = x.options ? x.options[0]!.value : x.kind === "email" ? "a@b.co" : "x";
      const base = `/${ats}/${board}/${id}`;
      const res = await fetch(`${mock.url}${base}${post}`, { method: "POST", redirect: "manual", body: multipart(v, { name: fileField.name, filename: "r.pdf", data: Buffer.from("x") }) });
      expect(res.status, ats).toBe(303);
      const conf = await (await get(res.headers.get("location")!)).text();
      expect(conf).toMatch(/Thank you for applying/);
      expect((await fetch(`${mock.url}${base}`, { method: "POST", body: multipart(v) })).status).toBe(405);
    }
  });

  it("confirmation pages need a real submission id", async () => {
    expect((await get("/greenhouse/example-capital/jobs/1000/confirmation?submission=nope")).status).toBe(404);
  });
});

describe("multipart parser", () => {
  it("parses fields, repeated names and files", () => {
    const b = "XyZ";
    const body = Buffer.from([
      `--${b}`, 'Content-Disposition: form-data; name="a"', "", "1",
      `--${b}`, 'Content-Disposition: form-data; name="a"', "", "2",
      `--${b}`, 'Content-Disposition: form-data; name="f"; filename="x.pdf"', "Content-Type: application/pdf", "", "PDFDATA\r\nline2",
      `--${b}`, 'Content-Disposition: form-data; name="empty"; filename=""', "Content-Type: application/octet-stream", "", "",
      `--${b}--`, "",
    ].join("\r\n"));
    const out = parseBody(`multipart/form-data; boundary=${b}`, body);
    expect(out.fields).toEqual({ a: ["1", "2"] });
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.filename).toBe("x.pdf");
    expect(out.files[0]!.data.toString()).toBe("PDFDATA\r\nline2");
  });
  it("parses urlencoded and json", () => {
    expect(parseBody("application/x-www-form-urlencoded", Buffer.from("a=1&b=two+words")).fields).toEqual({ a: "1", b: "two words" });
    expect(parseBody("application/json", Buffer.from('{"a":"1","n":2}')).fields).toEqual({ a: "1", n: "2" });
  });
});
