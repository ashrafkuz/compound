import { describe, expect, it } from "vitest";
import { isKnownEvent, sanitizeProps } from "./analytics-sanitize";

describe("analytics payloads", () => {
  it("never carries eligibility, work auth, phone or email", () => {
    const out = sanitizeProps({
      step: 4, level: 2, via: "parser",
      email: "maya@berkeley.edu", phone: "510-555-0142", gender: "woman", raceEthnicity: "x", veteran: false, workAuth: "visa",
      visaType: "F-1", needsSponsorshipNow: true, firstGen: true, gpa: 3.7,
      note: "reach me at maya@berkeley.edu", other: "call 510-555-0142",
      big: { nested: true },
    });
    expect(out).toEqual({ step: 4, level: 2, via: "parser" });
  });
  it("only knows the documented events", () => {
    expect(isKnownEvent("signup_started")).toBe(true);
    expect(isKnownEvent("eligibility_saved")).toBe(false);
  });
});
