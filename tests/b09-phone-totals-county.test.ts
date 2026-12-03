import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { customerDiscountLine } from "@/lib/ivr/flow";
import { countyFor } from "@/lib/county-towns";

/* Books deep check B-09 (Dec 3, 2026), phone side: with "Charge sales tax by the delivery county" on, the phone's spoken
   totals use the delivery address's county rate, the same as the saved order; Off (the starting value) = today. */
const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const base = { salesTaxPercent: "8.125", taxRatesByZone: undefined };
const day = { note: "Customer discount: 10% off", discountCents: 1000, zone: "", feeCents: 0, subtotalCents: 9000, address: ADDRESS };

describe("B-09 on the phone: spoken totals follow the county switch", () => {
  it("off (today): the business-wide rate, address or not", () => {
    const off = customerDiscountLine([day], { ...base, salesTaxByCounty: "" } as never)!;
    expect(off.beforeCents).toBe(10000 + Math.round(10000 * 0.08125));
  });

  it("on: the delivery county's rate", () => {
    const county = countyFor(ADDRESS);
    expect(county).toBeTruthy();
    const on = customerDiscountLine([day], { ...base, salesTaxByCounty: "on", salesTaxCountyRates: `${county}: 5` } as never)!;
    expect(on.beforeCents).toBe(10500);
  });

  it("both phone totals pass the delivery address", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    // merged with Books B4 (Dec 3, 2026): the address, then the untaxed items
    expect(src).toMatch(/settings(, o\.order\.eventDate\))?, data\.address\)? \/\* B-09/);
    expect(src).toContain("d.feeCents, s, d.address)");
    expect(src).toContain("({ address: data.address, note: o.order.offerNote,");
  });
});
