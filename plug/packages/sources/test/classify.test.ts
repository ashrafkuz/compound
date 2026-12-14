import { describe, expect, it } from "vitest";
import { FakeLlm } from "@plug/core";
import { classYearsFor, classifyPostings, eligibilityGroupsFor, isRelevantTitle, parseGreenhouse, programTypeFor, workAuthRuleFor } from "../src";
import { fixture } from "./helpers";

const now = new Date("2026-12-14T12:00:00Z");

describe("rules", () => {
  it("keeps intern and early-program titles, drops senior and full-time roles", () => {
    for (const t of ["Summer 2027 Software Engineering Intern", "Sophomore Summer Analyst", "Women in Finance Insight Day", "Early Careers Discovery Program", "Case Competition 2027", "First-Generation Scholars Fellowship", "Rising Senior Intern"]) expect(isRelevantTitle(t), t).toBe(true);
    for (const t of ["Senior Software Engineer", "Vice President, Credit Risk", "MBA Summer Associate", "Engagement Manager", "Program Analyst", "PhD Research Intern"]) expect(isRelevantTitle(t), t).toBe(false);
  });

  it("maps program types", () => {
    expect(programTypeFor("Women in Finance Insight Day").type).toBe("diversity");
    expect(programTypeFor("Freshman Discovery Day").type).toBe("early_insight");
    expect(programTypeFor("Sophomore Summer Analyst").type).toBe("sophomore_internship");
    expect(programTypeFor("Software Engineering Intern").type).toBe("summer_internship");
    expect(programTypeFor("National Case Competition").type).toBe("case_competition");
    expect(programTypeFor("Scholarship for Future Bankers").type).toBe("scholarship");
  });

  it("reads class-year hints", () => {
    expect(classYearsFor("Sophomore Insight Week").classYears).toEqual([2]);
    expect(classYearsFor("Freshman Discovery Day").classYears).toEqual([1]);
    expect(classYearsFor("Summer Analyst", "Open to rising juniors.").classYears).toEqual([2]);
    expect(classYearsFor("Summer Analyst", "For rising sophomores and rising juniors.").classYears).toEqual([1, 2]);
    expect(classYearsFor("Intern", "Open to students graduating in 2028.", now).classYears).toEqual([3]);
    const g = classYearsFor("Intern", "graduating between December 2028 and June 2029", now);
    expect(g.gradWindow).toEqual({ from: "2028-12", to: "2029-06" });
    expect(g.classYears).toEqual([2, 3]);
  });

  it("reads work-authorization rules", () => {
    expect(workAuthRuleFor("Candidates must be authorized to work in the U.S. without the need for current or future visa sponsorship.")).toBe("no_sponsorship");
    expect(workAuthRuleFor("We are unable to sponsor visas for this role")).toBe("no_sponsorship");
    expect(workAuthRuleFor("This role requires U.S. citizenship due to export control rules.")).toBe("require_us_person");
    expect(workAuthRuleFor("Sponsorship is available.")).toBe("any");
    expect(workAuthRuleFor("Great team, great snacks.")).toBe("unknown");
  });

  it("reads eligibility groups but ignores EEO boilerplate", () => {
    expect(eligibilityGroupsFor("Insight Day", "This program is designed for students who identify as women.")).toEqual(["women"]);
    expect(eligibilityGroupsFor("Summer Analyst", "We are an equal opportunity employer and do not discriminate on the basis of race, veteran status or disability.")).toEqual([]);
    expect(eligibilityGroupsFor("Black Leaders Summit", "")).toEqual(["urm"]);
    expect(eligibilityGroupsFor("Scholars", "This fellowship is open to first-generation college students.")).toEqual(["first_gen"]);
  });
});

describe("classifyPostings", () => {
  it("classifies the Greenhouse fixture with rules and uses the LLM only for the ambiguous posting", async () => {
    const llm = new FakeLlm();
    const postings = parseGreenhouse(JSON.parse(fixture("greenhouse-examplecap.json")), "examplecap", { firmName: "Example Capital" });
    const drafts = await classifyPostings(postings, llm, { now });
    expect(drafts.map((d) => d.title)).toEqual(["2027 Sophomore Summer Analyst - Investment Banking", "Summer 2027 Software Engineering Intern", "Women in Finance Insight Day", "Program Analyst"]);
    const [ib, swe, women, ambiguous] = drafts as [any, any, any, any];
    expect(ib).toMatchObject({ programType: "sophomore_internship", track: "finance_ib", classYears: [2], workAuthRule: "no_sponsorship", eligibilityGroups: [], gradWindow: { from: "2028-12", to: "2029-06" }, method: "rules", requisitionId: "REQ-1001" });
    expect(ib.confidence).toBeGreaterThanOrEqual(0.85);
    expect(swe).toMatchObject({ programType: "summer_internship", track: "tech_swe", classYears: [3], workAuthRule: "require_us_person" });
    expect(women).toMatchObject({ programType: "diversity", eligibilityGroups: ["women"], classYears: [1, 2] });
    expect(ambiguous).toMatchObject({ method: "llm", workAuthRule: "any" });
    expect(ambiguous.confidence).toBeLessThan(0.85);
    expect(llm.calls.map((c) => c.task)).toEqual(["sources.classify"]);
    expect(ib.programKey).toBe("example-capital:sophomore-analyst-investment-banking");
  });
});
