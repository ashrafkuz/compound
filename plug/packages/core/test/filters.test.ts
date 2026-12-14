import { describe, expect, it } from "vitest";
import { hardFilter, priorityScore } from "../src/matching/filters";
import { makeProgram, makeStudent } from "../src/testing";

const now = new Date("2026-12-14T12:00:00Z");

describe("hardFilter", () => {
  const classYears = [1, 2, 3, 4];
  const programYears: number[][] = [[1], [2], [1, 2], [3, 4], []];
  for (const cy of classYears) {
    for (const py of programYears) {
      it(`class year ${cy} vs program ${JSON.stringify(py)}`, () => {
        const r = hardFilter(makeStudent({ profile: { classYear: cy } }), makeProgram({ classYears: py }), { now });
        if (py.length === 0) {
          expect(r.eligible).toBe(true);
          expect(r.unknowns).toContain("class_year");
        } else expect(r.eligible).toBe(py.includes(cy));
      });
    }
  }

  const authCases: Array<[string, any, string, boolean]> = [
    ["citizen / require_us_person", { status: "us_citizen", needsSponsorshipNow: false, needsSponsorshipFuture: false }, "require_us_person", true],
    ["PR / require_us_person", { status: "permanent_resident", needsSponsorshipNow: false, needsSponsorshipFuture: false }, "require_us_person", true],
    ["F-1 / require_us_person", { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true }, "require_us_person", false],
    ["F-1 future sponsorship / no_sponsorship", { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true }, "no_sponsorship", false],
    ["F-1 no sponsorship needed / no_sponsorship", { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: false }, "no_sponsorship", true],
    ["F-1 / any", { status: "visa", visaType: "F-1", needsSponsorshipNow: true, needsSponsorshipFuture: true }, "any", true],
  ];
  for (const [name, wa, rule, ok] of authCases) {
    it(`work auth: ${name}`, () => {
      const r = hardFilter(makeStudent({ workAuth: wa }), makeProgram({ workAuthRule: rule as any }), { now });
      expect(r.eligible).toBe(ok);
    });
  }

  it("unknown work auth is an unknown, not a pass", () => {
    const r = hardFilter(makeStudent({ workAuth: null }), makeProgram({ workAuthRule: "no_sponsorship" }), { now });
    expect(r.eligible).toBe(true);
    expect(r.unknowns).toContain("work_auth");
  });

  const groupCases: Array<[string, any, string[], boolean]> = [
    ["first-gen student / first-gen program", { firstGen: true, useForMatching: true, eeoAnswerMode: {} }, ["first_gen"], true],
    ["first-gen student not opted in", { firstGen: true, useForMatching: false, eeoAnswerMode: {} }, ["first_gen"], false],
    ["no eligibility data / women's program", null, ["women"], false],
    ["woman / women's program", { gender: "Woman", useForMatching: true, eeoAnswerMode: {} }, ["women"], true],
    ["urm / urm or women program", { raceEthnicity: ["Hispanic or Latino"], useForMatching: true, eeoAnswerMode: {} }, ["women", "urm"], true],
    ["veteran program, not veteran", { veteran: false, useForMatching: true, eeoAnswerMode: {} }, ["veteran"], false],
    ["school-specific: berkeley", null, ["school:uc berkeley"], true],
    ["school-specific: other school", null, ["school:stanford"], false],
  ];
  for (const [name, elig, groups, ok] of groupCases) {
    it(`eligibility group: ${name}`, () => {
      const r = hardFilter(makeStudent({ eligibility: elig }), makeProgram({ eligibilityGroups: groups as any }), { now });
      expect(r.eligible).toBe(ok);
    });
  }

  it("location: no relocation and no city match", () => {
    const s = makeStudent({ profile: { relocate: false, locationCity: "Berkeley, CA", preferredCities: ["San Francisco"] } });
    expect(hardFilter(s, makeProgram({ locations: ["Chicago, IL"] }), { now }).reasons).toContain("location");
    expect(hardFilter(s, makeProgram({ locations: ["San Francisco, CA"] }), { now }).eligible).toBe(true);
    expect(hardFilter(s, makeProgram({ locations: ["Remote"] }), { now }).eligible).toBe(true);
  });

  it("closed, excluded firm, already applied, graduation window", () => {
    expect(hardFilter(makeStudent(), makeProgram({ closesAt: "2026-12-01T00:00:00Z" }), { now }).reasons).toContain("closed");
    expect(hardFilter(makeStudent({ preferences: { excludedFirms: ["example capital"] } }), makeProgram(), { now }).reasons).toContain("excluded_firm");
    expect(hardFilter(makeStudent(), makeProgram(), { now, appliedRequisitions: new Set(["firm-1:1001"]) }).reasons).toContain("already_applied");
    expect(hardFilter(makeStudent(), makeProgram({ gradWindow: { from: "2028-12", to: "2029-06" } }), { now }).reasons).toContain("grad_window");
    expect(hardFilter(makeStudent(), makeProgram({ gradWindow: { from: "2029-12", to: "2030-06" } }), { now }).eligible).toBe(true);
  });
});

describe("priorityScore", () => {
  it("ranks a close deadline above a far one", () => {
    const a = priorityScore({ fit: 60, closesAt: "2026-12-18T00:00:00Z", priority: false, foundFirst: false, now });
    const b = priorityScore({ fit: 60, closesAt: "2027-04-01T00:00:00Z", priority: false, foundFirst: false, now });
    expect(a).toBeGreaterThan(b);
  });
});
