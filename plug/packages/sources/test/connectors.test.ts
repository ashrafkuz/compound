import { describe, expect, it } from "vitest";
import { fetchAshby, fetchGreenhouse, fetchLever, fetchSmartRecruiters, fetchWorkday, parseWorkdayUrl } from "../src";
import { fixture, testFetcher } from "./helpers";

describe("listing connectors (recorded fixtures, injected fetcher)", () => {
  it("Greenhouse: decodes content, keeps requisition ids and locations", async () => {
    const { f, fetch } = testFetcher({ "https://boards-api.greenhouse.io/v1/boards/examplecap/jobs?content=true": { body: fixture("greenhouse-examplecap.json") } });
    const jobs = await fetchGreenhouse("examplecap", f, { firmName: "Example Capital" });
    expect(jobs).toHaveLength(5);
    const ib = jobs[0]!;
    expect(ib).toMatchObject({ externalId: "4810001", firmName: "Example Capital", ats: "greenhouse", requisitionId: "REQ-1001", locations: ["New York, NY"], url: "https://job-boards.greenhouse.io/examplecap/jobs/4810001" });
    expect(ib.description).toContain("rising juniors");
    expect(ib.description).not.toContain("<p>");
    expect(jobs[1]!.requisitionId).toBe("4810002");
    expect(fetch.calls.some((c) => c.url.endsWith("/robots.txt"))).toBe(true);
  });

  it("Lever: hosted URL, all locations, lists folded into the description", async () => {
    const { f } = testFetcher({ "https://api.lever.co/v0/postings/northgate?mode=json": { body: fixture("lever-northgate.json") } });
    const jobs = await fetchLever("northgate", f, { firmName: "Northgate Partners" });
    expect(jobs).toHaveLength(3);
    expect(jobs[0]).toMatchObject({ ats: "lever", locations: ["New York, NY", "Chicago, IL"], url: "https://jobs.lever.co/northgate/6b1f0c1e-1111-4a6e-9a51-000000000001" });
    expect(jobs[0]!.description).toMatch(/unable to sponsor/);
    expect(jobs[2]!.locations).toContain("Remote");
    expect(jobs[2]!.comp).toMatch(/USD 45-55/);
  });

  it("Ashby: skips unlisted jobs, adds secondary locations and comp", async () => {
    const { f } = testFetcher({ "https://api.ashbyhq.com/posting-api/job-board/tidepool?includeCompensation=true": { body: fixture("ashby-tidepool.json") } });
    const jobs = await fetchAshby("tidepool", f, { firmName: "Tidepool Labs" });
    expect(jobs.map((j) => j.title)).toEqual(["Product Management Intern, Summer 2027", "Staff Engineer"]);
    expect(jobs[0]).toMatchObject({ locations: ["San Francisco, CA", "New York, NY"], comp: "$50/hr", ats: "ashby" });
  });

  it("SmartRecruiters: builds public job URLs and pages until totalFound", async () => {
    const { f, fetch } = testFetcher({ "https://api.smartrecruiters.com/v1/companies/LarkspurConsulting/postings?limit=100&offset=0": { body: fixture("smartrecruiters-larkspur.json") } });
    const jobs = await fetchSmartRecruiters("LarkspurConsulting", f);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ firmName: "Larkspur Consulting", url: "https://jobs.smartrecruiters.com/LarkspurConsulting/744000012345678", requisitionId: "REF123", locations: ["Boston, MA, United States"] });
    expect(fetch.calls.filter((c) => c.url.includes("/postings")).length).toBe(1);
  });

  it("Workday: read-only cxs search via POST, job URLs and requisition ids", async () => {
    const site = parseWorkdayUrl("https://saltmarsh.wd5.myworkdayjobs.com/en-US/Saltmarsh_Careers")!;
    expect(site).toEqual({ host: "saltmarsh.wd5.myworkdayjobs.com", tenant: "saltmarsh", site: "Saltmarsh_Careers" });
    const { f, fetch } = testFetcher({ "https://saltmarsh.wd5.myworkdayjobs.com/wday/cxs/saltmarsh/Saltmarsh_Careers/jobs": { body: fixture("workday-saltmarsh.json") } });
    const jobs = await fetchWorkday(site, f, { firmName: "Saltmarsh Asset Management" });
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ ats: "workday", requisitionId: "R250001", url: "https://saltmarsh.wd5.myworkdayjobs.com/Saltmarsh_Careers/job/New-York-NY/2027-Summer-Analyst---Investment-Management_R250001" });
    expect(fetch.calls.find((c) => c.url.endsWith("/jobs"))!.method).toBe("POST");
  });

  it("can point at the mock ATS listing APIs", async () => {
    const { f, fetch } = testFetcher({ "http://localhost:4100/greenhouse/v1/boards/example-capital/jobs?content=true": { body: '{"jobs":[]}' } }, { respectRobots: false });
    expect(await fetchGreenhouse("example-capital", f, { baseUrl: "http://localhost:4100/greenhouse" })).toEqual([]);
    expect(fetch.calls).toHaveLength(1);
  });
});
