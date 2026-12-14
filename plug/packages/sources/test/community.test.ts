import { describe, expect, it } from "vitest";
import { fetchCommunityList, parseCommunityList, SIMPLIFY_README_URL } from "../src";
import { fixture, testFetcher } from "./helpers";

describe("community list connector", () => {
  it("parses the current SimplifyJobs HTML-table README (recorded excerpt)", () => {
    const rows = parseCommunityList(fixture("simplify-readme-excerpt.md"));
    expect(rows.length).toBe(22);
    expect(rows[0]).toMatchObject({ firmName: "APEX Analytix", title: "Application Developer Intern", locations: ["Greensboro, NC"], category: "Software Engineering Internship Roles" });
    const smartsheet = rows.find((r) => r.firmName === "Smartsheet")!;
    expect(smartsheet.url).toBe("https://job-boards.greenhouse.io/smartsheetjobads/jobs/8477285");
    const amazon = rows.find((r) => r.firmName === "Amazon")!;
    expect(amazon.title).toBe("Software Development Engineer Intern");
    // "↳" rows inherit the company above
    const rtp = rows.find((r) => r.title === "Real-Time Payments Intern")!;
    expect(rtp.firmName).toBe("The Clearing House");
    expect(rtp.locations).toEqual(["Winston-Salem, NC", "NYC"]);
    expect(rows.some((r) => r.category === "Quantitative Finance Internship Roles")).toBe(true);
  });

  it("parses the older Markdown pipe-table format with flags", () => {
    const rows = parseCommunityList(fixture("legacy-community.md"));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ firmName: "Example Capital", title: "Summer 2027 Software Engineering Intern", requiresCitizenship: true, url: "https://job-boards.greenhouse.io/examplecap/jobs/4810003" });
    expect(rows[1]).toMatchObject({ firmName: "Example Capital", title: "Quant Research Intern", noSponsorship: true });
    expect(rows[2]).toMatchObject({ firmName: "Tidepool Labs", closed: true, url: null });
  });

  it("fetches through the polite fetcher", async () => {
    const { f } = testFetcher({ [SIMPLIFY_README_URL]: { body: fixture("legacy-community.md") } });
    expect(await fetchCommunityList(SIMPLIFY_README_URL, f)).toHaveLength(3);
  });
});
