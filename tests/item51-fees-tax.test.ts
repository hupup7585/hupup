import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan item 51 (Abraham, Dec 2, 2026, 1:34 AM ET): General settings > Fees and Tax. The delivery promo price per
 * zone, sales tax per delivery zone, and the added fees list (each "Needs Claude to connect" before it is charged by
 * itself). With nothing changed, every price and tax is exactly as before.
 */
import { describeFee, feeFromForm, parseFees, parseTaxRates, promoCents, taxPercentFor } from "@/lib/fees-tax";
import { zoneFee, PROMO_CENTS } from "@/lib/delivery-areas";
import { totalsWithFee } from "@/lib/pricing";
import { SETTING_DEFAULTS } from "@/lib/settings";

const PROMO_ON = { deliveryPromoOn: true, deliveryPromoStart: "", deliveryPromoEnd: "" };

describe("item 51: delivery promo price per zone", () => {
  it("defaults are today's: Kiryas Joel free, nearby towns $10, no promo anywhere else", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(promoCents("local", d as never)).toBe(PROMO_CENTS.local);
    expect(promoCents("area", d as never)).toBe(PROMO_CENTS.area);
    expect(promoCents("outside", d as never)).toBeNull();
    expect(zoneFee("outside", { ...PROMO_ON, deliveryFeeOutsideCents: "2000" }, "2027-01-05")).toBe(2000);
    expect(zoneFee("area", PROMO_ON, "2027-01-05")).toBe(1000);
  });

  it("the Owner's prices are used while the promo is on, and not when it is off", () => {
    const s = { ...PROMO_ON, deliveryPromoKjCents: "500", deliveryPromoAreaCents: "0", deliveryPromoOutsideCents: "1200", deliveryFeeOutsideCents: "2000" };
    expect(zoneFee("local", s, "2027-01-05")).toBe(500);
    expect(zoneFee("area", s, "2027-01-05")).toBe(0);
    expect(zoneFee("outside", s, "2027-01-05")).toBe(1200);
    expect(zoneFee("outside", { ...s, deliveryPromoOn: false }, "2027-01-05")).toBe(2000);
  });
});

describe("item 51: sales tax per delivery zone", () => {
  it("a zone's own rate, else the business-wide rate; nothing set = as before", () => {
    const base = { salesTaxPercent: "8.125" };
    expect(totalsWithFee(10000, "Monroe", 1000, base)).toMatchObject({ taxCents: 894, taxPercent: "8.125" });
    const s = { ...base, taxRatesByZone: JSON.stringify([{ zone: "Middletown", percent: "8.375" }]) };
    expect(taxPercentFor("middletown", s)).toBe("8.375");
    expect(totalsWithFee(10000, "Middletown", 0, s)).toMatchObject({ taxCents: 838, taxPercent: "8.375" });
    expect(totalsWithFee(10000, "Monroe", 0, s).taxPercent).toBe("8.125");
    // a tax-exempt order clears the zone rates too (order-pricing)
    expect(totalsWithFee(10000, "Middletown", 0, { salesTaxPercent: "0", taxRatesByZone: "" }).taxCents).toBe(0);
    expect(readFileSync("src/lib/order-pricing.ts", "utf8").match(/salesTaxPercent: "0", taxRatesByZone: ""/g)).toHaveLength(2);
  });

  it("odd saved rates are left out", () => {
    expect(parseTaxRates(JSON.stringify([{ zone: "A", percent: "99" }, { zone: "B", percent: "x" }, { zone: "C", percent: "7" }, { zone: "c", percent: "8" }]))).toEqual([{ zone: "C", percent: "7" }]);
    expect(parseTaxRates("not json")).toEqual([]);
  });
});

describe("item 51: added fees", () => {
  it("the form checks the amount and dates; the list keeps every field", () => {
    const f = (m: Record<string, string>) => feeFromForm((k) => m[k] ?? "", "x");
    expect(f({ name: "Late Pickup", amount: "abc" })).toHaveProperty("errors");
    expect(f({ name: "Holiday", amount: "20", when: "dates", start: "2027-04-10" })).toHaveProperty("errors");
    const ok = f({ name: "Late Pickup", amount: "25.50", when: "manual", taxed: "no", onPhone: "yes", on: "on" });
    expect(ok).toEqual({ fee: expect.objectContaining({ amountCents: 2550, taxed: false, onPhone: true, on: true, when: "manual" }) });
    const fee = (ok as { fee: import("@/lib/fees-tax").AddedFee }).fee;
    expect(parseFees(JSON.stringify([fee]))).toEqual([fee]);
    expect(describeFee(fee)).toBe("$25.50, added by staff on an order, not taxed, said on the phone.");
  });

  it("nothing charges a fee by itself; automatic fees only while the Owner's switch is on (deep check A-22)", () => {
    for (const f of ["src/lib/pricing.ts", "src/lib/order-pricing.ts", "src/lib/orders.ts"]) expect(readFileSync(f, "utf8"), f).not.toContain("addedFees");
    expect(readFileSync("src/lib/orders.ts", "utf8")).toContain("autoFeesForBooking(");
    expect(readFileSync("src/app/admin/(app)/settings/FeesTaxSection.tsx", "utf8")).toContain("feeStatus(f, autoOn ? true : String(s.addedFeesAutomatic))");
  });
});

describe("payments audit: zone tax rates for the built-in zones, and rates whose zone is gone", () => {
  it("offers the built-in zones and flags a rate no order can get", async () => {
    const { BUILT_IN_ZONES, orphanTaxZones, taxPercentFor } = await import("@/lib/fees-tax");
    expect(BUILT_IN_ZONES).toContain("Anywhere else in Orange County");
    expect(orphanTaxZones([{ zone: "Monroe" }, { zone: "anywhere else in orange county" }, { zone: "Old Zone" }], ["Monroe"])).toEqual(["Old Zone"]);
    expect(taxPercentFor("Anywhere else in Orange County", { salesTaxPercent: "8.125", taxRatesByZone: JSON.stringify([{ zone: "Anywhere else in Orange County", percent: "8.375" }]) })).toBe("8.375");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/settings/FeesTaxSection.tsx", "utf8")).toContain("data-zone-tax-orphan");
  });
});

describe("payments audit: plain zone codes use the built-in zones' rates", () => {
  it("kj and area (no delivery map) follow Kiryas Joel and Nearby towns", async () => {
    const { taxPercentFor } = await import("@/lib/fees-tax");
    const s = { salesTaxPercent: "8.125", taxRatesByZone: JSON.stringify([{ zone: "Kiryas Joel", percent: "7" }, { zone: "Nearby towns", percent: "7.5" }]) };
    expect(taxPercentFor("kj", s)).toBe("7");
    expect(taxPercentFor("area", s)).toBe("7.5");
    expect(taxPercentFor("kj", { salesTaxPercent: "8.125", taxRatesByZone: "" })).toBe("8.125");
  });
});

describe("item 51: staff-added fees connected to the order page (Admin's 5a9e43ad)", () => {
  it("Added by Staff on an Order shows as connected (Add Service); Every Order and dates fees still wait", async () => {
    const { feeStatus, FEE_PENDING, FEE_MANUAL_CONNECTED } = await import("@/lib/fees-tax");
    expect(feeStatus({ when: "manual", on: true })).toEqual({ connected: true, label: FEE_MANUAL_CONNECTED });
    expect(feeStatus({ when: "manual", on: false })).toEqual({ connected: true, label: `${FEE_MANUAL_CONNECTED} (Off)` });
    expect(feeStatus({ when: "every_order", on: true })).toEqual({ connected: false, label: "Waiting: Automatic Added Fees Is Off" }); // deep check A-22: added by itself once the switch is on
    expect(FEE_PENDING).toBeTruthy();
    expect(feeStatus({ when: "dates", on: true }, true)).toEqual({ connected: true, label: "Added to New Bookings" });
    const page = readFileSync("src/app/admin/(app)/settings/FeesTaxSection.tsx", "utf8");
    expect(page).toContain("data-fee-connected");
    expect(page).toContain("data-fee-pending");
    // the order page's Add Service list really lists them (Admin's side)
    expect(readFileSync("src/app/admin/(app)/orders/[id]/ServicesPanel.tsx", "utf8")).toContain('optgroup label="Added Fees"');
  });
});
