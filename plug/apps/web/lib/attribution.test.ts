import { describe, expect, it } from "vitest";
import { attributionFromUrl, cleanCode, decodeAttribution, encodeAttribution } from "./attribution";

describe("attribution", () => {
  it("keeps UTMs and a cleaned code", () => {
    const a = attributionFromUrl(new URL("https://plug.example/?utm_source=instagram&utm_campaign=launch&ref=Maya-Codes"));
    expect(a?.utm).toEqual({ utm_source: "instagram", utm_campaign: "launch" });
    expect(a?.code).toBe("maya-codes");
    expect(attributionFromUrl(new URL("https://plug.example/pricing"))).toBeNull();
  });
  it("drops unsafe codes", () => {
    expect(cleanCode("<script>")).toBeUndefined();
    expect(cleanCode("a")).toBeUndefined();
    expect(cleanCode("plug-ig")).toBe("plug-ig");
  });
  it("round-trips through the cookie encoding and rejects junk", () => {
    const a = { utm: { utm_source: "tiktok" }, code: "friend1", source: "friend" as const, landing: "/", at: "2026-12-14T00:00:00.000Z" };
    expect(decodeAttribution(encodeAttribution(a))).toEqual(a);
    expect(decodeAttribution("not-base64!!")).toBeNull();
    expect(decodeAttribution(undefined)).toBeNull();
  });
});
