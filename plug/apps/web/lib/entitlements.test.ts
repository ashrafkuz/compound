import { describe, expect, it } from "vitest";
import { assertEntitled, canUseFrequency, canUseLevel, EntitlementError, entitlementsFor, foundingEligibleFor, isPassActive, seasonStart } from "./entitlements";

const now = new Date("2026-12-14T12:00:00Z");
const season = { planCode: "season", startsAt: "2026-12-01T00:00:00Z", endsAt: "2027-04-01T00:00:00Z" };

describe("passes", () => {
  it("is active only inside its window and not refunded", () => {
    expect(isPassActive(season, now)).toBe(true);
    expect(isPassActive({ ...season, refundedAt: "2026-12-10T00:00:00Z" }, now)).toBe(false);
    expect(isPassActive({ ...season, endsAt: "2026-12-14T11:59:59Z" }, now)).toBe(false);
    expect(isPassActive({ ...season, startsAt: "2026-12-15T00:00:00Z" }, now)).toBe(false);
    expect(isPassActive(null, now)).toBe(false);
  });
  it("seasons are Jan, May and Sep blocks", () => {
    expect(seasonStart(now).toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(seasonStart(new Date("2027-02-10T00:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(seasonStart(new Date("2027-06-10T00:00:00Z")).toISOString()).toBe("2027-05-01T00:00:00.000Z");
  });
});

describe("free plan", () => {
  const free = entitlementsFor(null, { now, draftsUsed: 2 });
  it("caps autopilot, frequency and drafts", () => {
    expect(free.paid).toBe(false);
    expect(canUseLevel(free, 1)).toBe(true);
    expect(canUseLevel(free, 2)).toBe(false);
    expect(canUseFrequency(free, "weekly")).toBe(true);
    expect(canUseFrequency(free, "daily")).toBe(false);
    expect(free.draftsRemaining).toBe(3);
    expect(() => assertEntitled(free, "autopilot_level", 3)).toThrow(EntitlementError);
    expect(() => assertEntitled(free, "sms")).toThrow(EntitlementError);
    expect(() => assertEntitled(free, "exports")).toThrow(EntitlementError);
    expect(() => assertEntitled(free, "calendar_feed")).toThrow(EntitlementError);
    expect(() => assertEntitled(free, "drafting")).not.toThrow();
    expect(() => assertEntitled(entitlementsFor(null, { now, draftsUsed: 5 }), "drafting")).toThrow(EntitlementError);
  });
  it("an expired or refunded pass falls back to free", () => {
    expect(entitlementsFor({ ...season, refundedAt: "2026-12-02T00:00:00Z" }, { now }).paid).toBe(false);
  });
});

describe("paid plan", () => {
  const paid = entitlementsFor(season, { now, draftsUsed: 50 });
  it("unlocks everything", () => {
    expect(paid.paid).toBe(true);
    expect(paid.draftsRemaining).toBeNull();
    for (const g of ["sms", "exports", "calendar_feed", "drafting"] as const) expect(() => assertEntitled(paid, g)).not.toThrow();
    expect(() => assertEntitled(paid, "autopilot_level", 3)).not.toThrow();
    expect(() => assertEntitled(paid, "run_frequency", "daily")).not.toThrow();
  });
});

describe("founding cohort", () => {
  it("is eligible before the cutoff while seats remain", () => {
    const base = { userCreatedAt: "2026-12-14T00:00:00Z", foundingPassesIssued: 10, alreadyHasFounding: false, now };
    expect(foundingEligibleFor(base)).toBe(true);
    expect(foundingEligibleFor({ ...base, foundingPassesIssued: 200 })).toBe(false);
    expect(foundingEligibleFor({ ...base, alreadyHasFounding: true })).toBe(false);
    expect(foundingEligibleFor({ ...base, userCreatedAt: "2027-02-15T08:00:00Z" })).toBe(false);
  });
  it("founding-eligible free users may pick paid features at onboarding", () => {
    const e = entitlementsFor(null, { now, foundingEligible: true });
    expect(canUseLevel(e, 3)).toBe(true);
    expect(() => assertEntitled(e, "sms")).not.toThrow();
  });
});
