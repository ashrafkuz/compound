import { describe, expect, it } from "vitest";
import { forecastWindow, opensInWords } from "../src";

describe("forecastWindow", () => {
  it("projects last year's dates onto the next cycle", () => {
    const f = forecastWindow([{ cycle: "2026", openedAt: "2026-01-06T00:00:00Z", closedAt: "2026-02-01T00:00:00Z" }], "2027")!;
    expect(f.opensAt!.slice(0, 10)).toBe("2027-01-06");
    expect(f.closesAt!.slice(0, 10)).toBe("2027-02-01");
    expect(f.basis).toBe("opened Jan 6 last year");
  });

  it("handles programs that open in the autumn before the cycle year", () => {
    const f = forecastWindow([{ cycle: "2026", openedAt: "2025-09-15T00:00:00Z", closedAt: "2025-10-20T00:00:00Z" }], "2027")!;
    expect(f.opensAt!.slice(0, 10)).toBe("2026-09-15");
  });

  it("averages several cycles, weighting the most recent", () => {
    const f = forecastWindow([
      { cycle: "2024", openedAt: "2024-01-20T00:00:00Z", closedAt: null },
      { cycle: "2026", openedAt: "2026-01-10T00:00:00Z", closedAt: null },
      { cycle: "2025", openedAt: "2025-01-14T00:00:00Z", closedAt: null },
    ], "2027")!;
    const day = Number(f.opensAt!.slice(8, 10));
    expect(day).toBeGreaterThanOrEqual(10);
    expect(day).toBeLessThan(15);
    expect(f.basis).toMatch(/based on 3 past cycles/);
  });

  it("returns null with no usable history", () => {
    expect(forecastWindow([], "2027")).toBeNull();
    expect(forecastWindow([{ cycle: "2026", openedAt: null, closedAt: null }], "2027")).toBeNull();
    expect(forecastWindow([{ cycle: "2027", openedAt: "2027-01-01", closedAt: null }], "2027")).toBeNull();
  });

  it("phrases the window like the feed", () => {
    expect(opensInWords("2027-01-06T00:00:00Z", new Date("2026-12-14T00:00:00Z"))).toBe("Opens in about 3 weeks");
  });
});
