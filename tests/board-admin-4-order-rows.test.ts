import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Board, Admin column item 4: the order page's per-item second-day rows (checked at 390 px: no sideways scroll), named
   "<Category> - <Item>" like the first-day rows; the single "Second day (50% off)" row only when there are no per-item rows. */
describe("order page second-day rows", () => {
  it("per-item rows with the item's full name; one row only as a fallback", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("data-second-day-item");
    expect(page).toContain("it ? itemDisplayName(it.categoryName, it.name) : l.name");
    expect(page).toContain("o.offerDiscountCents < 0 && !secondDayItemLines(items, o)");
  });
});
