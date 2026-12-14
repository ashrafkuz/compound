import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

describe("csv", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
    expect(csvCell(["a", "b"])).toBe("a; b");
    expect(csvCell(new Date("2027-01-06T00:00:00Z"))).toBe("2027-01-06T00:00:00.000Z");
  });
  it("defuses spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });
  it("writes a header and CRLF rows", () => {
    const out = toCsv([{ firm: "Northbeam", status: "submitted" }, { firm: "Acme, Inc", status: "queued" }], [
      { key: "firm", label: "Firm" },
      { key: "status", label: "Status" },
    ]);
    expect(out).toBe('Firm,Status\r\nNorthbeam,submitted\r\n"Acme, Inc",queued\r\n');
  });
});
