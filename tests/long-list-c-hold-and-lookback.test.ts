import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Long list item C (Dec 3, 2026): two numbers that were fixed in code are now in Admin > All Settings, each starting
 * at today's value: the short hold while a late payment is checked (4 minutes) and the days the hourly Sola check looks
 * back (45). Blank or out of range = today's value.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});

import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { IDLE_MINUTES, lateClaimMinutes } from "@/lib/late-payment";
import { CATCH_UP_DAYS, sweepLookbackDays } from "@/lib/sola-sweep";

beforeEach(() => {
  h.s = {};
});

describe("late payment check hold and Sola look-back, from Admin", () => {
  it("defaults are today's values and both are editable in All Settings", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).latePaymentClaimMinutes).toBe(String(IDLE_MINUTES));
    expect((SETTING_DEFAULTS as Record<string, unknown>).solaSweepLookbackDays).toBe(String(CATCH_UP_DAYS));
    expect([await lateClaimMinutes(), await sweepLookbackDays()]).toEqual([4, 45]);
    for (const k of ["latePaymentClaimMinutes", "solaSweepLookbackDays"]) {
      const d = configDef(k)!;
      expect(d.mode).toBe("edit");
      expect(d.rule!("10")).toBeFalsy(); // a good value saves
      expect(d.rule!("0")).toBeTruthy(); // below the lowest is refused
    }
  });
  it("the Owner's values are used", async () => {
    h.s = { latePaymentClaimMinutes: "7", solaSweepLookbackDays: "60" };
    expect([await lateClaimMinutes(), await sweepLookbackDays()]).toEqual([7, 60]);
  });
  it("blank or out of range falls back to today's", async () => {
    h.s = { latePaymentClaimMinutes: "", solaSweepLookbackDays: "500" };
    expect([await lateClaimMinutes(), await sweepLookbackDays()]).toEqual([4, 45]);
  });
  it("the hourly job and the Record on Order button read the setting", () => {
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain("sweepLookbackDays()");
    const sweep = readFileSync("src/lib/sola-sweep.ts", "utf8");
    expect(sweep.match(/CATCH_UP_DAYS \* 86_400_000/g)).toBeNull();
    expect(readFileSync("src/lib/late-payment.ts", "utf8")).toContain("inMinutes(claimMin, now)");
  });
});
