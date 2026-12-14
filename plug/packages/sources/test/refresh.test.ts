import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { FakeLlm } from "@plug/core";
import { closeDb, getDb, resetTestDb, schema as s, seed } from "@plug/db";
import { communityCoverage, ensureSource, refreshCatalog, SIMPLIFY_ATTRIBUTION } from "../src";
import { fixture, testFetcher } from "./helpers";

const GH = "https://boards-api.greenhouse.io/v1/boards/examplecap/jobs?content=true";
const LIST = "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/README.md";
const PAGE = "https://bluefin.example/careers/students";
const BROKEN = "https://api.lever.co/v0/postings/brokenboard?mode=json";

let ghBody = fixture("greenhouse-examplecap.json");
const routes = {
  [GH]: () => ({ body: ghBody }),
  [LIST]: { body: fixture("legacy-community.md") },
  [PAGE]: { body: fixture("careers-page.html") },
  [BROKEN]: { status: 500, body: "oops" },
};

let ids: Record<string, string> = {};
const db = () => getDb();

async function programByTitle(title: string) {
  const [p] = await db().select().from(s.programs).where(eq(s.programs.title, title));
  return p!;
}

beforeAll(async () => {
  await resetTestDb();
  await seed(getDb());
  ids = {
    community: await ensureSource(db(), "community_list", "SimplifyJobs Summer 2027", { url: LIST, attribution: SIMPLIFY_ATTRIBUTION }),
    gh: await ensureSource(db(), "ats_api", "greenhouse:examplecap", { ats: "greenhouse", board: "examplecap", firmName: "Example Capital" }),
    page: await ensureSource(db(), "page", "Bluefin students page", { url: PAGE, firmName: "Bluefin Advisory" }),
    broken: await ensureSource(db(), "ats_api", "lever:brokenboard", { ats: "lever", board: "brokenboard", firmName: "Broken Board Co" }),
    registry: await ensureSource(db(), "registry", "Early programs registry", {
      csv: "firm,title,program_type,track,class_years,eligibility_groups,work_auth_rule,locations,last_cycle,last_opened,last_closed,rolling,apply_url,notes,confidence\nExample Capital,Sophomore Diversity Summit,diversity,finance_ib,1;2,first_gen,unknown,New York NY,2026,2026-01-06,2026-02-01,false,https://example-capital.example/summit,From research,0.6\n",
    }),
  };
});
afterAll(closeDb);

describe("refreshCatalog", () => {
  const now1 = new Date("2026-12-14T10:00:00Z");
  it("first run: upserts, publishes high-confidence records, sends the rest to QA, records errors", async () => {
    const { f } = testFetcher(routes);
    const sum = await refreshCatalog(db(), { fetcher: f, now: now1, llm: new FakeLlm(), sourceIds: Object.values(ids) });
    expect(sum.sources).toBe(5);
    expect(sum.errors).toBe(1);
    expect(sum.perSource.find((p) => p.name === "lever:brokenboard")!.error).toMatch(/500/);
    const [broken] = await db().select().from(s.sources).where(eq(s.sources.id, ids.broken!));
    expect(broken!.lastStatus).toBe("error");
    expect(sum.communityNew).toBe(2); // the closed listing is ignored

    const ib = await programByTitle("2027 Sophomore Summer Analyst - Investment Banking");
    expect(ib).toMatchObject({ status: "live", classYears: [2], workAuthRule: "no_sponsorship", requisitionId: "REQ-1001", foundFirst: true });
    const swe = await programByTitle("Summer 2027 Software Engineering Intern");
    expect(swe.status).toBe("live");
    expect(swe.foundFirst).toBe(false); // already on the community list
    const ambiguous = await programByTitle("Program Analyst");
    expect(ambiguous.status).toBe("draft");
    expect(await db().select().from(s.qaItems).where(eq(s.qaItems.programId, ambiguous.id))).toHaveLength(1);
    const senior = await db().select().from(s.programs).where(eq(s.programs.title, "Senior Software Engineer, Payments"));
    expect(senior).toHaveLength(0);

    // Page extraction and registry rows always go through QA.
    const insight = await programByTitle("Sophomore Insight Week");
    expect(insight.status).toBe("draft");
    const summit = await programByTitle("Sophomore Diversity Summit");
    expect(summit.status).toBe("draft");
    const qaReasons = (await db().select().from(s.qaItems)).map((q) => q.reason);
    expect(qaReasons).toContain("registry_new");
    expect(qaReasons).toContain("new_extracted");

    // program_cycles history: this cycle for ATS postings, last cycle for registry rows.
    const cycles = await db().select().from(s.programCycles);
    expect(cycles.find((c) => c.programKey === ib.programKey && c.cycle === "2027")).toBeTruthy();
    const summitCycle = cycles.find((c) => c.programKey === summit.programKey)!;
    expect(summitCycle.cycle).toBe("2026");
    expect(summitCycle.openedAt!.slice(0, 10)).toBe("2026-01-06");

    const cov = await communityCoverage(db());
    expect(cov.covered).toBeGreaterThanOrEqual(1);
  });

  it("second run: unchanged stays put, eligibility change goes back to QA, missing postings close", async () => {
    const data = JSON.parse(ghBody);
    data.jobs[0].content = data.jobs[0].content.replace("rising juniors graduating between December 2028 and June 2029", "rising sophomores and rising juniors");
    data.jobs = data.jobs.filter((j: any) => j.id !== 4810004); // Women in Finance Insight Day disappears
    ghBody = JSON.stringify(data);
    const { f } = testFetcher(routes);
    const now2 = new Date("2026-12-15T10:00:00Z");
    const sum = await refreshCatalog(db(), { fetcher: f, now: now2, llm: new FakeLlm(), sourceIds: [ids.gh!] });
    const gh = sum.perSource[0]!;
    expect(gh).toMatchObject({ changed: 1, closed: 1, new: 0 });
    expect(gh.unchanged).toBeGreaterThanOrEqual(2);

    const ib = await programByTitle("2027 Sophomore Summer Analyst - Investment Banking");
    expect(ib.status).toBe("draft");
    expect(ib.classYears).toEqual([1, 2]);
    const [qa] = await db().select().from(s.qaItems).where(and(eq(s.qaItems.programId, ib.id), eq(s.qaItems.reason, "eligibility_changed")));
    expect((qa!.diff as any).classYears).toEqual({ before: [2], after: [1, 2] });

    const women = await programByTitle("Women in Finance Insight Day");
    expect(women.status).toBe("closed");
    const [cycle] = await db().select().from(s.programCycles).where(and(eq(s.programCycles.programKey, women.programKey), eq(s.programCycles.cycle, "2027")));
    expect(cycle!.closedAt).not.toBeNull();
  });

  it("an empty response from a board that had programs doesn't close everything", async () => {
    const { f } = testFetcher({ ...routes, [GH]: { body: '{"jobs":[]}' } });
    const sum = await refreshCatalog(db(), { fetcher: f, now: new Date("2026-12-16T10:00:00Z"), llm: new FakeLlm(), sourceIds: [ids.gh!] });
    expect(sum.perSource[0]!.closed).toBe(0);
  });
});
