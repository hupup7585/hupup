import { afterEach, describe, expect, it, vi } from "vitest";

/* OT-05: text auto-replies while "texts to test numbers only" is on: test numbers only (today) or sent like a catalog. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { testWindowBlocks } from "@/lib/sms";

afterEach(() => vi.unstubAllEnvs());

describe("auto-replies in the test window", () => {
  it("test (default): only the test numbers; send: everyone who asked; other texts stay held", async () => {
    expect(SETTING_DEFAULTS.autoReplyTestWindow).toBe("test");
    vi.stubEnv("VERCEL_ENV", "production");
    await saveSetting("smsTestOnly", true);
    await saveSetting("smsTestNumbers", "+18455550100");
    clearSettingsCache();
    expect(await testWindowBlocks("+18455550199", "auto_reply:3")).toBe(true);
    expect(await testWindowBlocks("+18455550100", "auto_reply:3")).toBe(false);
    await saveSetting("autoReplyTestWindow", "send");
    clearSettingsCache();
    expect(await testWindowBlocks("+18455550199", "auto_reply:3")).toBe(false);
    expect(await testWindowBlocks("+18455550199", "order_confirmation")).toBe(true);
  });
});
