import { describe, expect, it } from "vitest";
import { FakeLlm, makeStudent } from "@plug/core";
import { factCheck } from "../src/index";

const ctx = makeStudent();
const llm = new FakeLlm();
const firm = [{ fact: "A two-day program for first and second year students.", url: "http://localhost:4100/greenhouse/example-capital/jobs/1001" }];

describe("factCheck", () => {
  it("supports claims that match the records", async () => {
    const r = await factCheck("At Golden Bear Coffee I ran weekend shifts for a team of 6. I pitched a consumer staples stock to 40 members.", ctx, firm, llm);
    expect(r.ok).toBe(true);
    expect(r.claims).toHaveLength(2);
    expect(r.claims[0]).toMatchObject({ label: "supported", source: "resume.experience[0].bullets[0]" });
  });

  it("labels rephrased claims as paraphrase", async () => {
    const r = await factCheck("I want to learn how a deal team checks its numbers.", ctx, firm, llm);
    expect(r.ok).toBe(true);
    expect(r.claims[0]!.label).toBe("paraphrase");
  });

  it("catches an invented number", async () => {
    const r = await factCheck("I pitched a consumer staples stock to 400 members.", ctx, firm, llm);
    expect(r.ok).toBe(false);
    expect(r.unsupported).toEqual(["I pitched a consumer staples stock to 400 members."]);
    expect(r.claims[0]!.label).toBe("unsupported");
  });

  it("catches an inflated title", async () => {
    const r = await factCheck("I was president of the investment club my first year.", ctx, firm, llm);
    expect(r.ok).toBe(false);
    expect(r.unsupported[0]).toMatch(/president/);
  });

  it("catches an invented organization and skill", async () => {
    expect((await factCheck("Last summer I interned at Northwind Partners.", ctx, firm, llm)).ok).toBe(false);
    expect((await factCheck("I write most of my models in SQL.", ctx, firm, llm)).ok).toBe(false);
  });

  it("accepts firm facts from the posting", async () => {
    const r = await factCheck('The posting says it is "a two-day program for first and second year students".', ctx, firm, llm);
    expect(r.ok).toBe(true);
  });
});
