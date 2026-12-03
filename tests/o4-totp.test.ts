import { describe, it, expect, beforeAll } from "vitest";
import { base32Encode, base32Decode, totpAt, totpMatches, sealSecret, openSecret, newRecoveryCodes, recoveryHash, newTotpSecret, otpauthLink } from "@/lib/totp";

beforeAll(() => { process.env.AUTH_SECRET ??= "o4-test-secret-o4-test-secret-o4-test"; });

describe("O4 authenticator codes (RFC 6238)", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("time %i gives %s (the RFC 6238 example codes)", (t, code) => {
    expect(totpAt(secret, new Date(t * 1000))).toBe(code);
  });
  it("base32 goes both ways", () => {
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });
  it("accepts one step either side, never two", () => {
    const now = new Date(1234567890 * 1000);
    expect(totpMatches(secret, "005924", now)).toBe(true);
    expect(totpMatches(secret, totpAt(secret, new Date(now.getTime() - 30_000)), now)).toBe(true);
    expect(totpMatches(secret, totpAt(secret, new Date(now.getTime() + 90_000)), now)).toBe(false);
    expect(totpMatches(secret, "12345", now)).toBe(false);
  });
  it("the kept secret is encrypted and opens again", () => {
    const s = newTotpSecret();
    const sealed = sealSecret(s);
    expect(sealed).not.toContain(s);
    expect(openSecret(sealed)).toBe(s);
    expect(openSecret(sealed.slice(0, -2) + "xx")).toBeNull();
  });
  it("ten recovery codes, hashed the same however typed", () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(recoveryHash(codes[0].toUpperCase().replace("-", " "))).toBe(recoveryHash(codes[0]));
  });
  it("the app link names the business", () => {
    expect(otpauthLink("ABC", "Sam")).toContain("issuer=Hup%20Up%20Attractions");
  });
});
