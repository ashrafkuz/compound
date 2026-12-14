import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson } from "../src/crypto";
import { redact } from "../src/util";

describe("crypto", () => {
  it("round-trips and never stores plaintext", () => {
    const blob = encryptJson({ gender: "Woman", firstGen: true });
    expect(blob).not.toContain("Woman");
    expect(decryptJson(blob)).toEqual({ gender: "Woman", firstGen: true });
  });
  it("redacts emails, phones and sensitive keys", () => {
    const r = redact({ note: "mail a@b.edu or 510-555-0100", gender: "x", nested: { visaType: "F-1" } }) as any;
    expect(r.note).toBe("mail [email] or [phone]");
    expect(r.gender).toBe("[redacted]");
    expect(r.nested.visaType).toBe("[redacted]");
  });
});
