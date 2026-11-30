import { describe, expect, it } from "vitest";
import { splitAddress } from "@/lib/pay-prefill";
import { splitBillingAddress } from "@/lib/billing-address";

/* Deep check Nov 30, 2026, item B (main session): the payment link prefill and the card's billing address split an address
   the same way, and accept "City ST ZIP" (no comma before the state) and "City, ST, ZIP" (a comma before the ZIP). Both
   used to put the whole address in the street with no city or state, so Sola's page showed the long street. */
const cases: [string, Record<string, string>][] = [
  // newly understood
  ["12 Forest Rd, Monroe NY 10950", { street: "12 Forest Rd", city: "Monroe", state: "NY", zip: "10950" }],
  ["12 Forest Road, Monroe, NY, 10950", { street: "12 Forest Road", city: "Monroe", state: "NY", zip: "10950" }],
  ["5 Main St, Unit 2, Kiryas Joel NY 10950-1234", { street: "5 Main St, Unit 2", city: "Kiryas Joel", state: "NY", zip: "10950" }],
  ["7 Bakertown Rd, Monroe New York 10950", { street: "7 Bakertown Rd", city: "Monroe", state: "NY", zip: "10950" }],
  ["3 Elm St, Harriman, ny, 10926", { street: "3 Elm St", city: "Harriman", state: "NY", zip: "10926" }],
  // as before
  ["12 Forest Road, Monroe, NY 10950", { street: "12 Forest Road", city: "Monroe", state: "NY", zip: "10950" }],
  ["5 Main St, Unit 2, Kiryas Joel, NY 10950-1234", { street: "5 Main St, Unit 2", city: "Kiryas Joel", state: "NY", zip: "10950" }],
  ["7 Bakertown Rd, Monroe, New York 10950", { street: "7 Bakertown Rd", city: "Monroe", state: "NY", zip: "10950" }],
  ["51 Forest Rd Monroe 10950", { street: "51 Forest Rd Monroe 10950", zip: "10950" }],
  ["12 Forest Road", { street: "12 Forest Road" }],
];

describe("item B: one address split for Sola", () => {
  for (const [a, want] of cases) {
    it(a, () => {
      expect(splitAddress(a)).toEqual(want);
      expect(splitBillingAddress(a)).toEqual(want);
    });
  }
  it("empty", () => {
    expect(splitAddress("")).toEqual({});
    expect(splitBillingAddress(null)).toEqual({});
  });
});
