import { describe, expect, it, vi } from "vitest";

/* New plan WF-6-10 (Website-First p.7: the tax default must be confirmed, Dec 3, 2026). Switch taxConfirmOn, default Off.
   Confirming records who, when and who it was checked with; the rate itself never changes. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Abraham" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); } }));

import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { parseTaxConfirmation, taxRateConfirmed } from "@/lib/tax-confirm";
import { confirmTaxRateAction } from "@/app/admin/(app)/settings/tax-confirm-actions";
import { todayISO } from "@/lib/dates";

describe("sales tax rate confirmation (WF-6-10, switch Off by default)", () => {
  it("is off by default and nothing is confirmed", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).taxConfirmOn).toBe(false);
    expect(parseTaxConfirmation("")).toBeNull();
    expect(parseTaxConfirmation("not json")).toBeNull();
  });
  it("Confirm This Rate records the rate, who, the day and who it was checked with; a new rate needs confirming again", async () => {
    const rate = String((await getSettings()).salesTaxPercent);
    const f = new FormData();
    f.set("checkedWith", "  The   accountant ");
    await expect(confirmTaxRateAction(f)).rejects.toThrow("NEXT_REDIRECT");
    const st = await getSettings();
    const c = parseTaxConfirmation((st as Record<string, unknown>).taxConfirmed);
    expect(c).toEqual({ percent: rate, by: "Abraham", day: todayISO(), checkedWith: "The accountant" });
    expect(String(st.salesTaxPercent)).toBe(rate); // the rate itself is unchanged
    expect(taxRateConfirmed(rate, c)).toBe(true);
    expect(taxRateConfirmed(`${rate}0`, c)).toBe(true); // 8.125 and 8.1250 are the same rate
    await saveSetting("salesTaxPercent" as never, "8.5" as never);
    expect(taxRateConfirmed(String((await getSettings()).salesTaxPercent), c)).toBe(false);
  });
});
