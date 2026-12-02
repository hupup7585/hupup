import { describe, expect, it, vi } from "vitest";

/* Q62 (Abraham, Dec 1, 2026, 10:32 PM ET): the safety check on sensitive settings (live refunds, live payments) is locked
   on and cannot be switched off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { guardOn, SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import { specFor } from "@/lib/config-registry";

describe("the safety check is locked on", () => {
  it("is on to start, and a value saved as off is never used", async () => {
    expect(SETTING_DEFAULTS.sensitiveSwitchGuard).toBe(true);
    await saveSetting("sensitiveSwitchGuard", false, null);
    expect((await getSettings()).sensitiveSwitchGuard).toBe(true);
    expect(await guardOn()).toBe(true);
  });
  it("covers live refunds and live payments", () => {
    expect(Object.keys(SENSITIVE_SWITCHES)).toEqual(expect.arrayContaining(["liveRefundsOn", "solaPhonePayOn", "stripeProvider"]));
  });
  it("cannot be switched in All settings", () => {
    expect(specFor("sensitiveSwitchGuard")?.mode).toBe("locked");
  });
});
