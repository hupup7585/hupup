import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4 ("the hold lengths offered"): the longest staff hold is an Owner setting (staffHoldMaxDays,
   90 days at first, 1 to 365) with a plain explanation, instead of a fixed 90. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { holdEndFrom, maxHoldDays } from "@/lib/staff-hold";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const now = new Date("2026-12-01T17:00:00Z");

describe("the longest staff hold", () => {
  it("is 90 days at first; the Owner can change it; holds follow the new limit", async () => {
    expect(await maxHoldDays()).toBe(90);
    await expect(holdEndFrom({ amount: "91", unit: "days" }, now)).rejects.toThrow(/at most 90 days/);
    await saveSetting("staffHoldMaxDays", "120", null, "test");
    clearSettingsCache();
    expect(await maxHoldDays()).toBe(120);
    expect((await holdEndFrom({ amount: "100", unit: "days" }, now)).getTime()).toBe(now.getTime() + 100 * 86_400_000);
    await expect(holdEndFrom({ amount: "121", unit: "days" }, now)).rejects.toThrow(/at most 120 days/);
    await saveSetting("staffHoldMaxDays", "0", null, "test");
    clearSettingsCache();
    expect(await maxHoldDays()).toBe(90); // an odd saved value falls back to 90
  });

  it("is on All settings with limits 1 to 365 and a plain explanation", () => {
    const d = configDefs().find((x) => x.key === "staffHoldMaxDays")!;
    expect(d).toMatchObject({ mode: "edit", type: "int", min: 1, max: 365 });
    expect(d.explain?.what).toContain("safety limit");
  });
});
