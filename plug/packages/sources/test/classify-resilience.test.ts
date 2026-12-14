import { describe, expect, it } from "vitest";
import type { LlmClient } from "@plug/core";
import { classifyPostings } from "../src";

describe("classifyPostings resilience", () => {
  it("skips a posting the model fails on instead of failing the whole batch", async () => {
    const calls: string[] = [];
    const llm = {
      json: async (req: { input?: { title?: string } }) => {
        calls.push(String(req.input?.title));
        throw new Error("output cut off in sources.classify");
      },
      text: async () => { throw new Error("unused"); },
    } as unknown as LlmClient;
    const postings = [
      { title: "Summer Analyst Intern", firmName: "Example Capital", locations: ["New York, NY"], url: "https://example.com/1", externalId: "1" },
      { title: "Ambiguous Program Associate", firmName: "Example Capital", locations: ["New York, NY"], url: "https://example.com/2", externalId: "2", description: "A program for students." },
    ];
    const out = await classifyPostings(postings as never, llm);
    expect(out.map((d) => d.title)).toContain("Summer Analyst Intern");
  });
});
