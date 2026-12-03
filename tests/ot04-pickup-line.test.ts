import { describe, expect, it } from "vitest";

/* OT-04 (deep check, Dec 3, 2026): the "(pickup <date>)" after each day in the payment link email and receipt is a
   setting (payBreakdownPickupLine): "kept" = today, "removed" leaves it out. */
import { payBreakdownText, type PayBreakdown } from "@/lib/pay-breakdown";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const b = { days: [{ eventDate: "2026-12-10", pickupDate: "2026-12-11", lines: [{ label: "Bounce house", cents: 15000 }] }], discounts: [], alreadyPaid: [], paidSoFarCents: 0, totalDueCents: 15000 } as unknown as PayBreakdown;

describe("pickup date line", () => {
  it("default kept = today's exact text", () => {
    expect(SETTING_DEFAULTS.payBreakdownPickupLine).toBe("kept");
    expect(payBreakdownText(b)).toBe(payBreakdownText(b, undefined, "kept"));
    expect(payBreakdownText(b).split("\n")[0]).toMatch(/^Thursday, December 10.* \(pickup Friday, December 11.*\)$/);
  });
  it("removed leaves only the rental day; the rest is the same", () => {
    const t = payBreakdownText(b, undefined, "removed");
    expect(t.split("\n")[0]).not.toContain("pickup");
    expect(t.split("\n").slice(1)).toEqual(payBreakdownText(b).split("\n").slice(1));
  });
  it("only kept or removed are accepted", () => {
    const d = configDef("payBreakdownPickupLine")!;
    expect(validateConfig(d, "removed").ok).toBe(true);
    expect(validateConfig(d, "other").ok).toBe(false);
  });
});
