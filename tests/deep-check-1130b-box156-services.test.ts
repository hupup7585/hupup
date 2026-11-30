import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { customerDiscountLine } from "@/lib/ivr/flow";

/* Deep check Nov 30, 11:58 AM ET, B15: box 156's "the total of your order" left out staff-added services (and their
   tax) while "your new total" had them, so the new total sounded higher than the total before the discount. */
describe("deep check 11:58 B15", () => {
  it("the total before the discount includes the day's services", () => {
    const s = { salesTaxPercent: "8.125" } as never;
    const day = { note: "Customer discount: 10% off", discountCents: 2000, zone: "kj", feeCents: 1000, subtotalCents: 18000 };
    const plain = customerDiscountLine([day], s)!.beforeCents;
    expect(customerDiscountLine([{ ...day, extraCents: 10813 }], s)!.beforeCents).toBe(plain + 10813);
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("extraCents: (t!.servicesCents ?? 0) + (t!.servicesTaxCents ?? 0)");
  });
});
