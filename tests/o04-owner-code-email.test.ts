import { beforeAll, describe, expect, it, vi } from "vitest";

/* O-04 (Hark for Abraham, Dec 2, 2026): the Owner's sign-in code email is an Admin setting (All Settings > Sign-in >
   ownerCodeEmail); blank = today's fixed address. O-08: the unused SHORT_SESSION_HOURS constant is gone. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }),
  cookies: async () => ({ set: () => undefined, get: () => undefined, delete: () => undefined }),
}));
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, _s: string, text: string) => (h.emails.push({ to, text }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { readFileSync } from "node:fs";
import { OWNER_CODE_EMAIL, ownerCodeEmail, sendLoginEmailCode } from "@/lib/auth";
import { clearSettingsCache, SETTING_DEFAULTS } from "@/lib/settings";
import { publishNow } from "@/lib/setting-publish";
import { configDef, validateConfig } from "@/lib/config-registry";

beforeAll(() => {
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
});

describe("Owner code email", () => {
  it("blank (default) = today's fixed address", async () => {
    expect(SETTING_DEFAULTS.ownerCodeEmail).toBe("");
    expect(await ownerCodeEmail()).toBe(OWNER_CODE_EMAIL);
    await sendLoginEmailCode("(845) 777-7585");
    expect(h.emails.at(-1)?.to).toBe(OWNER_CODE_EMAIL);
  });
  it("the address set in All Settings gets the next code", async () => {
    await publishNow("ownerCodeEmail", "owner-codes@example.com", null, "test");
    clearSettingsCache();
    await sendLoginEmailCode("(845) 777-7585");
    expect(h.emails.at(-1)?.to).toBe("owner-codes@example.com");
    expect(h.emails.at(-1)?.text).toMatch(/\b\d{6}\b/);
  });
  it("a bad address is refused in All Settings", () => {
    expect(validateConfig(configDef("ownerCodeEmail")!, "not an email").ok).toBe(false);
    expect(validateConfig(configDef("ownerCodeEmail")!, "").ok).toBe(true);
  });
  it("O-08: the unused session constant is removed", () => {
    expect(readFileSync("src/lib/auth.ts", "utf8")).not.toContain("SHORT_SESSION_HOURS");
  });
});
