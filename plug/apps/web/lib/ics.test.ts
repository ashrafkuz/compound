import { describe, expect, it } from "vitest";
import { buildIcs, escapeIcsText, foldLine } from "./ics";

describe("ics", () => {
  it("escapes text per RFC 5545", () => {
    expect(escapeIcsText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });
  it("folds long lines at 75 octets without splitting characters", () => {
    const long = `SUMMARY:${"é".repeat(80)}`;
    const folded = foldLine(long);
    for (const part of folded.split("\r\n")) expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(long);
    expect(foldLine("SHORT:x")).toBe("SHORT:x");
  });
  it("builds a calendar with all-day and timed events and CRLF endings", () => {
    const ics = buildIcs({
      name: "Plug: deadlines",
      now: new Date("2026-12-14T12:00:00Z"),
      events: [
        { uid: "a@plug", start: new Date("2027-01-06T00:00:00Z"), allDay: true, summary: "Northbeam opens, Summer Analyst" },
        { uid: "b@plug", start: new Date("2027-01-10T17:30:00Z"), durationMinutes: 45, summary: "Interview", url: "https://example.com" },
      ],
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270106\r\nDTEND;VALUE=DATE:20270107");
    expect(ics).toContain("DTSTART:20270110T173000Z\r\nDTEND:20270110T181500Z");
    expect(ics).toContain("SUMMARY:Northbeam opens\\, Summer Analyst");
    expect(ics).toContain("DTSTAMP:20261214T120000Z");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
