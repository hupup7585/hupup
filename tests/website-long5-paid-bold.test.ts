import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Long list item 5 (Abraham, Dec 2, 2026, 8:20 PM ET): the page after paying shows the key facts in bold: the order
 * number, the delivery and pickup dates and times, Total Paid and Balance. Words unchanged; the address stays normal.
 */
describe("/paid key facts are bold", () => {
  const src = readFileSync("src/app/paid/page.tsx", "utf8");
  it("order, delivery, pickup, total paid and balance use bold", () => {
    expect(src).toContain('className="py-2.5 font-bold" data-paid-order');
    expect(src.match(/<dd className="text-right font-bold">/g)).toHaveLength(2);
    expect(src).toContain('font-bold" data-paid-total');
    expect(src).toContain('font-bold" data-paid-balance');
    expect(src).toContain('className="block font-normal" data-paid-address');
  });
});
