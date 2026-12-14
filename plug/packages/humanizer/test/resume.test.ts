import { describe, expect, it } from "vitest";
import { FakeLlm, type LlmJsonRequest } from "@plug/core";
import { parseResume, parseResumeText, pdfText, ResumeError } from "../src/index";
import { makeDocx, makePdf, RESUME_LINES } from "./helpers";

function expectJordan(r: Awaited<ReturnType<typeof parseResume>>) {
  expect(r.name).toBe("Jordan Synthetic");
  expect(r.email).toBe("jordan.synthetic@berkeley.edu");
  expect(r.education[0]).toMatchObject({ school: "University of California, Berkeley", degree: "B.A.", major: "Economics", gradYear: 2029, gradMonth: 5, gpa: 3.72 });
  expect(r.experience[0]).toMatchObject({ org: "Sunset Bagels", title: "Cashier", location: "Oakland, CA", start: "2024-06", end: "2025-08" });
  expect(r.experience[0]!.bullets).toEqual(["Trained 4 new hires on the register", "Counted the drawer at close for 14 months"]);
  expect(r.leadership[0]).toMatchObject({ org: "Cal Chess Club", title: "Treasurer", start: "2025-09", end: "present", bullets: ["Ran a $2,400 budget for 30 members"] });
  expect(r.skills).toEqual(["Excel", "Python", "Spanish"]);
  expect(r.awards).toEqual(["Dean's List, Fall 2025"]);
  expect(r.links[0]!.url).toBe("https://linkedin.com/in/jordan-synthetic");
}

describe("parseResume", () => {
  it("parses plain text", async () => {
    const r = await parseResume({ data: Buffer.from(RESUME_LINES.join("\n")), mime: "text/plain", filename: "resume.txt" }, new FakeLlm());
    expectJordan(r);
  });

  it("parses a DOCX (text extracted with mammoth)", async () => {
    const llm = new FakeLlm();
    const r = await parseResume({ data: makeDocx(RESUME_LINES), mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", filename: "resume.docx" }, llm);
    expectJordan(r);
    expect((llm.calls[0]!.input as { text: string }).text).toContain("Sunset Bagels");
  });

  it("sends a PDF as a base64 document block and parses it", async () => {
    const pdf = makePdf(RESUME_LINES);
    expect(await pdfText(pdf)).toContain("Sunset Bagels");
    let seen: LlmJsonRequest<unknown> | null = null;
    const base = new FakeLlm();
    const spy = {
      provider: "fake" as const,
      json: async <T,>(req: LlmJsonRequest<T>) => {
        seen = req as LlmJsonRequest<unknown>;
        return base.json(req);
      },
      text: base.text.bind(base),
    };
    const r = await parseResume({ data: pdf, mime: "application/pdf", filename: "resume.pdf" }, spy);
    expect(seen!.documents).toEqual([{ mime: "application/pdf", data: pdf.toString("base64") }]);
    expect(seen!.task).toBe("resume.parse");
    expectJordan(r);
  });

  it("rejects unsupported and oversized files", async () => {
    await expect(parseResume({ data: Buffer.from("x"), mime: "image/png", filename: "a.png" }, new FakeLlm())).rejects.toBeInstanceOf(ResumeError);
    await expect(parseResume({ data: Buffer.alloc(6 * 1024 * 1024, 32), mime: "text/plain", filename: "a.txt" }, new FakeLlm())).rejects.toThrow(/over/);
  });

  it("heuristic parser never invents a GPA", () => {
    const r = parseResumeText(RESUME_LINES.filter((l) => !l.startsWith("GPA")).join("\n"));
    expect(r.education[0]!.gpa).toBeUndefined();
  });
});
