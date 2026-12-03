import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decided item A35: password or a sent code (the decision, default); an authenticator app is the alternative (Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-the-authenticator-app";

import { SETTING_DEFAULTS } from "@/lib/settings";
import { base32Decode, base32Encode, otpauthUri, stepAt, totpCode, totpMatch } from "@/lib/totp";

const RFC_KEY = base32Encode(Buffer.from("12345678901234567890"));

describe("A35: authenticator app codes", () => {
  it("Off by default (the decision)", () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).authAppOn).toBe(false);
  });
  it("the standard codes (RFC 6238 SHA-1 test values, last 6 digits)", () => {
    expect(RFC_KEY).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(RFC_KEY).toString()).toBe("12345678901234567890");
    expect(totpCode(RFC_KEY, stepAt(59_000))).toBe("287082");
    expect(totpCode(RFC_KEY, stepAt(1_111_111_109_000))).toBe("081804");
    expect(totpCode(RFC_KEY, stepAt(1_234_567_890_000))).toBe("005924");
  });
  it("this step or one either side; never a used one again; wrong or short codes fail", () => {
    const now = 1_234_567_890_000;
    const s = stepAt(now);
    expect(totpMatch(RFC_KEY, totpCode(RFC_KEY, s), now)).toBe(s);
    expect(totpMatch(RFC_KEY, totpCode(RFC_KEY, s - 1), now)).toBe(s - 1);
    expect(totpMatch(RFC_KEY, totpCode(RFC_KEY, s + 1), now)).toBe(s + 1);
    expect(totpMatch(RFC_KEY, totpCode(RFC_KEY, s - 2), now)).toBeNull();
    expect(totpMatch(RFC_KEY, totpCode(RFC_KEY, s), now, s)).toBeNull();
    expect(totpMatch(RFC_KEY, "12345", now)).toBeNull();
    expect(otpauthUri(RFC_KEY, "Owner")).toBe(`otpauth://totp/Hup%20Up%20Attractions%3AOwner?secret=${RFC_KEY}&issuer=Hup%20Up%20Attractions&algorithm=SHA1&digits=6&period=30`);
  });
  it("set up, confirm with the first code, sign-in code used once, remove", async () => {
    const aa = await import("@/lib/auth-app");
    expect(await aa.authAppState(7)).toBe("off");
    const { key } = await aa.startAuthApp(7, "Owner");
    expect(await aa.authAppState(7)).toBe("pending");
    expect((await aa.pendingKeyFor(7, "Owner"))?.key).toBe(key);
    // the key is kept encrypted, never as typed
    const { getSettings } = await import("@/lib/settings");
    expect(String(((await getSettings()) as unknown as Record<string, unknown>).authAppSecrets)).not.toContain(key);
    const now = Date.now();
    expect(await aa.confirmAuthApp(7, "000000", now)).toBe(totpCode(key, stepAt(now)) === "000000");
    expect(await aa.confirmAuthApp(7, totpCode(key, stepAt(now)), now)).toBe(true);
    expect(await aa.authAppState(7)).toBe("on");
    // the setup code can't sign in again; the next step's code works once
    expect(await aa.checkAuthAppCode(7, totpCode(key, stepAt(now)), now)).toBe(false);
    const later = now + 30_000;
    expect(await aa.checkAuthAppCode(7, totpCode(key, stepAt(later)), later)).toBe(true);
    expect(await aa.checkAuthAppCode(7, totpCode(key, stepAt(later)), later)).toBe(false);
    await aa.removeAuthApp(7, 7);
    expect(await aa.authAppState(7)).toBe("off");
  });
  it("sign-in: Owner and Secretary only, behind the switch, the password's tries and lock", async () => {
    const auth = readFileSync("src/lib/" + "auth.ts", "utf8");
    const fn = auth.slice(auth.indexOf("export async function authAppLogin"), auth.indexOf("export async function hashPassword"));
    expect(fn).toContain('if (!aa.authAppOn((await getSettings()) as unknown as Record<string, unknown>)) return { ok: false, error: "Authenticator app sign-in is off." };');
    expect(fn).toContain('!aa.authAppRole(u.role) || (await aa.authAppState(u.id)) !== "on"');
    expect(fn).toContain("const maxFailures = (await signInTryLimits()).password;");
    expect(fn.indexOf("checkAuthAppCode")).toBeGreaterThan(fn.indexOf("failedLogins: sql`CASE"));
    const { authAppRole } = await import("@/lib/auth-app");
    expect([authAppRole("owner"), authAppRole("secretary"), authAppRole("delivery")]).toEqual([true, true, false]);
  });
});
