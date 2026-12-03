import { describe, expect, it } from "vitest";
import { parseCountyRates, taxPercentFor } from "@/lib/fees-tax";
import { totalsWithFee } from "@/lib/pricing";
import { booksOption } from "@/lib/books-options";

/* Books deep check B-09 (Dec 3, 2026): "Charge sales tax by the delivery county" (Off to start, accountant's OK): an
   order with no zone rate pays its delivery county's rate from the Owner's list; Off = exactly today's. */
const base = { salesTaxPercent: "8.125", taxRatesByZone: "" };
const on = { ...base, salesTaxByCounty: "on", salesTaxCountyRates: "Rockland: 8.375: 4331\nSullivan: 8" };

describe("sales tax by the delivery county", () => {
  it("Off (today): the business-wide rate whatever the address; a zone rate as before", () => {
    expect(taxPercentFor("area", base, "1 Main St, Monsey, NY 10952")).toBe("8.125");
    expect(totalsWithFee(10_000, "area", 0, base, "1 Main St, Monsey, NY 10952")).toEqual(totalsWithFee(10_000, "area", 0, base));
    expect(taxPercentFor("Kiryas Joel", { ...base, taxRatesByZone: JSON.stringify([{ zone: "Kiryas Joel", percent: "7" }]) }, "1 Main St, Monsey")).toBe(taxPercentFor("Kiryas Joel", { ...base, taxRatesByZone: JSON.stringify([{ zone: "Kiryas Joel", percent: "7" }]) }));
  });
  it("On: Rockland and Sullivan addresses use their rates; Orange and unknown towns keep the business-wide rate", () => {
    expect(taxPercentFor("area", on, "1 Main St, Monsey, NY 10952")).toBe("8.375");
    expect(taxPercentFor("area", on, "5 Elm, Monticello, NY 12701")).toBe("8");
    expect(taxPercentFor("area", on, "1 Main St, Monroe, NY 10950")).toBe("8.125");
    expect(taxPercentFor("area", on, "1 Main St, Nowhere, NY")).toBe("8.125");
    expect(taxPercentFor("area", on)).toBe("8.125");
    expect(totalsWithFee(10_000, "area", 0, on, "1 Main St, Monsey, NY 10952")).toMatchObject({ taxCents: 838, taxPercent: "8.375", totalCents: 10_838 });
  });
  it("the county list is checked; the switch needs the accountant's OK", () => {
    expect(parseCountyRates("Rockland: 8.375: 4331")).toEqual([{ county: "Rockland", percent: "8.375", code: "4331" }]);
    expect(parseCountyRates("Rockland 8")).toBeNull();
    expect(parseCountyRates("Rockland: 25")).toBeNull();
    expect(booksOption({ salesTaxByCounty: "on" }, "salesTaxByCounty")).toBe("");
    expect(booksOption({ salesTaxByCounty: "on", booksOptionsAccountantOk: "salesTaxByCounty" }, "salesTaxByCounty")).toBe("on");
  });
});
