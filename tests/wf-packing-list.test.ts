import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { packingTotals } from "@/lib/packing-list";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan WF-8-4 / WF-10-1 (Website-First p.8, Dec 3, 2026): the day's packing list on Deliveries, switch Off. */
describe("Deliveries packing list (switch packingListOn, Off by default)", () => {
  it("adds up the items going out and coming back, per item name", () => {
    const stops = [
      { o: { id: 1 }, stop: "delivery" as const },
      { o: { id: 2 }, stop: "delivery" as const },
      { o: { id: 3 }, stop: "pickup" as const },
    ];
    const items = [
      { orderId: 1, qty: 1, name: "Castle" },
      { orderId: 2, qty: 2, name: "Castle" },
      { orderId: 2, qty: 1, name: "Air Hockey" },
      { orderId: 3, qty: 1, name: "Slide" },
      { orderId: 9, qty: 5, name: "Not on today's stops" },
    ];
    expect(packingTotals(stops, items)).toEqual({ out: [{ name: "Air Hockey", qty: 1 }, { name: "Castle", qty: 3 }], back: [{ name: "Slide", qty: 1 }] });
  });
  it("is off by default and uses only the stops shown (a driver sees only their own)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).packingListOn).toBe(false);
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    // Main proof part 1 (WF-119): the required accessories join the list only while packingListAccessoriesOn is on
    expect(page).toContain("pl.packingTotals(stops, accNeeds ? pl.withRequiredAccessories(items, accNeeds, (id) => accNames.get(id)) : items)");
    expect(page).toMatch(/packingOn && packing\.out\.length/);
  });
});
