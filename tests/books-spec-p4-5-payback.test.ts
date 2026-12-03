import { describe, expect, it } from "vitest";
import { PAYBACK_ASSUMPTIONS, payback } from "@/lib/books-payback";

/* Books Spec P4-5 (Dec 3, 2026): payback per item with the assumptions shown. */
describe("Books Spec P4-5: item payback", () => {
  const bought = new Map([
    [1, "2026-01-10"],
    [2, "2025-12-01"],
    [3, "2026-11-01"],
  ]);
  const rows = payback(
    [
      { productId: 1, name: "Slide", incomeCents: 240000, repairsCents: 0, costCents: 600000 },
      { productId: 2, name: "Bounce", incomeCents: 900000, repairsCents: 100000, costCents: 500000 },
      { productId: 3, name: "Tent", incomeCents: 0, repairsCents: 5000, costCents: 100000 },
      { productId: 4, name: "No cost", incomeCents: 5000, repairsCents: 0, costCents: 0 },
    ],
    bought,
    "2026-12-03",
  );
  it("months, average, part paid back and months to go", () => {
    expect(rows.map((r) => r.name)).toEqual(["Tent", "Slide", "Bounce"]);
    const slide = rows.find((r) => r.name === "Slide")!;
    expect(slide).toMatchObject({ months: 12, netCents: 240000, perMonthCents: 20000, paidBackPct: 40, monthsToGo: 18 });
    expect(rows.find((r) => r.name === "Bounce")).toMatchObject({ months: 13, paidBackPct: 160, monthsToGo: 0 });
    expect(rows.find((r) => r.name === "Tent")).toMatchObject({ months: 2, paidBackPct: 0, monthsToGo: null });
  });
  it("the assumptions are written out", () => {
    expect(PAYBACK_ASSUMPTIONS).toMatch(/not counted/);
    expect(PAYBACK_ASSUMPTIONS).toMatch(/not a promise/);
  });
});
