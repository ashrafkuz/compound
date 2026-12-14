import { describe, expect, it } from "vitest";
import { FakeLlm } from "@plug/core";
import { extractFromPage, readPage } from "../src";
import { fixture } from "./helpers";

describe("extractFromPage", () => {
  const url = "https://bluefin.example/careers/students";
  it("reads the page with readability and keeps headings and links", () => {
    const page = readPage(url, fixture("careers-page.html"));
    expect(page.pageTitle).toBe("Students | Bluefin Advisory");
    expect(page.siteName).toBe("Bluefin Advisory");
    expect(page.text).toContain("Sophomore Insight Week");
    expect(page.headings.map((h) => h.text)).toContain("First-Generation Scholars Fellowship");
    expect(page.links.some((l) => l.href === "https://bluefin.example/apply/fgs")).toBe(true);
  });

  it("extracts programs through the sources.extractPage task, with confidence under the QA threshold", async () => {
    const llm = new FakeLlm();
    const drafts = await extractFromPage(url, fixture("careers-page.html"), llm);
    expect(llm.calls.map((c) => c.task)).toEqual(["sources.extractPage"]);
    expect(drafts.map((d) => d.title)).toEqual(["Sophomore Insight Week", "First-Generation Scholars Fellowship"]);
    const [week, fellowship] = drafts as [any, any];
    expect(week).toMatchObject({ firmName: "Bluefin Advisory", programType: "early_insight", classYears: [2], workAuthRule: "no_sponsorship", applyUrl: "https://bluefin.example/apply/insight-week", locations: ["San Francisco"] });
    expect(week.opensAt.slice(0, 10)).toBe("2027-01-06");
    expect(week.closesAt.slice(0, 10)).toBe("2027-02-14");
    expect(fellowship).toMatchObject({ programType: "fellowship", eligibilityGroups: ["first_gen"], classYears: [1, 2], rolling: true });
    for (const d of drafts) expect(d.confidence).toBeLessThan(0.85);
  });
});
