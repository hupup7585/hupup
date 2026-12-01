import { describe, expect, it } from "vitest";
import { countyFor } from "@/lib/books";

/* Deep check Nov 30, 2026 21:00 E4 (Books, sales tax by county): a town name in the street ("Monroe Ave", "Chester
   Ct") decided the county, so Rockland deliveries were booked at Orange's rate. The town after the street decides. */
describe("E4 countyFor uses the town, not a street named after a town", () => {
  it.each([
    ["12 Monroe Ave, Spring Valley, NY 10977", "Rockland"],
    ["5 Chester Ct, Monsey, NY 10952", "Rockland"],
    ["3 Monsey Rd, Monroe, NY 10950", "Orange"],
    ["48 Satmar Dr, Kiryas Joel, NY 10950", "Orange"],
    ["7 Liberty St, Monroe NY 10950", "Orange"],
    ["9 Main St, South Blooming Grove, NY 10914", "Orange"],
    ["1 Main St, Monticello, NY 12701", "Sullivan"],
    ["1 Nowhere Rd, Somewhere, CA 90210", "Orange (check)"],
    ["", "Orange (check)"],
  ])("%s -> %s", (addr, county) => expect(countyFor(addr)).toBe(county));
});
