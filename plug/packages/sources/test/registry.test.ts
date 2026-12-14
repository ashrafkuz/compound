import { describe, expect, it } from "vitest";
import { importRegistryCsv, loadAtsBoards, loadRegistryFile, RegistryCsvError } from "../src";

describe("registry", () => {
  it("the curated early-programs CSV parses and every row is a low-confidence draft for QA", () => {
    const drafts = loadRegistryFile();
    expect(drafts.length).toBeGreaterThanOrEqual(20);
    for (const d of drafts) {
      expect(d.method).toBe("registry");
      expect(d.confidence).toBeLessThan(0.85);
      expect(d.firmName && d.title).toBeTruthy();
      expect(d.notes ?? "").not.toMatch(/—/);
    }
    const gs = drafts.find((d) => d.firmName === "Goldman Sachs")!;
    expect(gs.locations).toEqual(["New York, NY", "Virtual"]);
    expect(new Set(drafts.map((d) => d.programKey)).size).toBe(drafts.length);
  });

  it("imports quoted fields and last cycle dates", () => {
    const csv = 'firm,title,program_type,track,class_years,eligibility_groups,work_auth_rule,locations,last_cycle,last_opened,last_closed,rolling,apply_url,notes,confidence\n"Example Capital, Inc.",Sophomore Insight Program,early_insight,finance_ib,1;2,first_gen,no_sponsorship,"New York, NY",2026,2026-01-06,2026-02-01,false,https://example.com/apply,"Says ""sophomores""",0.9\n';
    const [d] = importRegistryCsv(csv);
    expect(d).toMatchObject({ firmName: "Example Capital, Inc.", classYears: [1, 2], eligibilityGroups: ["first_gen"], workAuthRule: "no_sponsorship", locations: ["New York, NY"], notes: 'Says "sophomores"', confidence: 0.9 });
    expect(d!.lastCycle).toEqual({ cycle: "2026", openedAt: "2026-01-06T12:00:00.000Z", closedAt: "2026-02-01T12:00:00.000Z" });
  });

  it("rejects unknown program types", () => {
    expect(() => importRegistryCsv("firm,title,program_type\nA,B,party\n")).toThrow(RegistryCsvError);
  });

  it("the curated ATS boards list is well formed", () => {
    const boards = loadAtsBoards();
    expect(boards.length).toBeGreaterThan(50);
    for (const b of boards) {
      expect(["greenhouse", "lever", "ashby", "smartrecruiters", "workday"]).toContain(b.ats);
      if (b.ats === "workday") expect(b.workday?.host).toMatch(/\.myworkdayjobs\.com$/);
      expect(typeof b.verified).toBe("boolean");
    }
  });
});
