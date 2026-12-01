import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Decision (Abraham, Tue Dec 1, 2026, 4:51 PM ET): the payment hold minutes can be set no lower than 2 (at 1 the phone
 * would say "one minutes"). Admin refuses 0 or 1 with a clear message; a stored value below 2 is treated as 2.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { MIN_LINK_HOLD_MINUTES, clearSettingsCache, getSettings, linkHoldMinutes, saveSetting } from "@/lib/settings";
import { saveLinkHoldsAction } from "@/app/admin/(app)/settings/hold-actions";

const form = (phone: string, admin: string) => {
  const f = new FormData();
  f.set("phone", phone);
  f.set("admin", admin);
  return f;
};
beforeEach(() => clearSettingsCache?.());

describe("payment hold minutes: the lowest is 2 (Abraham, Dec 1, 2026, 4:51 PM ET)", () => {
  it("Admin refuses 0 or 1 with a clear message, for either hold; nothing is saved", async () => {
    await saveSetting("phoneLinkHoldMinutes" as never, "10" as never);
    await saveSetting("adminLinkHoldMinutes" as never, "25" as never);
    for (const [p, a] of [["1", "25"], ["0", "25"], ["10", "1"], ["10", "0"]]) {
      const r = await saveLinkHoldsAction(null, form(p, a));
      expect(r).toEqual({ ok: false, message: "Not saved. Each time must be a number of minutes from 2 to 240 (the lowest is 2 minutes)." });
    }
    clearSettingsCache?.();
    const s = await getSettings();
    expect([String(s.phoneLinkHoldMinutes), String(s.adminLinkHoldMinutes)]).toEqual(["10", "25"]);
  });

  it("2 is saved", async () => {
    expect(await saveLinkHoldsAction(null, form("2", "2"))).toEqual({ ok: true, message: "Saved" });
    clearSettingsCache?.();
    expect([await linkHoldMinutes("phone"), await linkHoldMinutes("admin")]).toEqual([2, 2]);
  });

  it("a stored value below 2 (saved before this rule, or by any other way) is treated as 2; empty or not a number: the default", async () => {
    expect(MIN_LINK_HOLD_MINUTES).toBe(2);
    for (const [stored, want] of [["1", 2], ["0", 2], ["-3", 2], ["7", 7], ["240", 240]] as const) {
      await saveSetting("phoneLinkHoldMinutes" as never, stored as never);
      clearSettingsCache?.();
      expect(await linkHoldMinutes("phone"), stored).toBe(want);
    }
    await saveSetting("adminLinkHoldMinutes" as never, "abc" as never);
    clearSettingsCache?.();
    expect(await linkHoldMinutes("admin")).toBe(25);
  });

  it("the Admin form and the settings editor both start at 2", () => {
    expect(readFileSync("src/app/admin/(app)/settings/LinkHoldForm.tsx", "utf8").match(/min=\{2\} max=\{240\}/g)).toHaveLength(2);
    const reg = readFileSync("src/lib/config-registry.ts", "utf8");
    expect(reg).toMatch(/phoneLinkHoldMinutes: \{[^}]*min: 2, max: 240 \}/);
    expect(reg).toMatch(/adminLinkHoldMinutes: \{[^}]*min: 2, max: 240 \}/);
  });
});
