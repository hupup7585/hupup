import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DRAFT_ITEM_DETAIL_LABELS, checkItemDetailLabels, checkItemDetails, itemDetailRows } from "@/lib/item-details";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-8 (Website-First p3-4 C; Dec 3, 2026): public item details, each shown only when filled. */
const details = "Castle Bounce House\ncapacity: Up to 8 children\npower: One outlet within 50 feet\n---\nLaser Tag\nage: 7 and up";
const preview = { VERCEL_ENV: "preview" };

describe("item details", () => {
  it("off by default: nothing", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteItemDetailsOn).toBe(false);
    expect(itemDetailRows({ siteItemDetails: details }, "Castle Bounce House", preview)).toEqual([]);
  });
  it("on: filled details show in a fixed order; empty ones show nothing; other items are not mixed in", () => {
    const s = { siteItemDetailsOn: true, siteItemDetails: details };
    expect(itemDetailRows(s, "castle bounce house", preview)).toEqual([
      { field: "capacity", label: DRAFT_ITEM_DETAIL_LABELS.capacity, text: "Up to 8 children" },
      { field: "power", label: DRAFT_ITEM_DETAIL_LABELS.power, text: "One outlet within 50 feet" },
    ]);
    expect(itemDetailRows(s, "Laser Tag", preview).map((r) => r.field)).toEqual(["age"]);
    expect(itemDetailRows(s, "Paddle Boat", preview)).toEqual([]);
  });
  it("the live site needs the Owner's field names", () => {
    const s = { siteItemDetailsOn: true, siteItemDetails: details };
    expect(itemDetailRows(s, "Laser Tag", { VERCEL_ENV: "production" })).toEqual([]);
    expect(itemDetailRows({ ...s, siteItemDetailLabels: "age: Ages" }, "Laser Tag", { VERCEL_ENV: "production" })).toEqual([{ field: "age", label: "Ages", text: "7 and up" }]);
  });
  it("checks the words in plain words; the item page shows them", () => {
    expect(checkItemDetails(details)).toBeNull();
    expect(checkItemDetails("Castle\ncost: 300")).toMatch(/capacity, age/);
    expect(checkItemDetails("Castle\npower: <b>")).toMatch(/Plain words/);
    expect(checkItemDetails("Castle\nspace: Middletown lawn")).toMatch(/Middletown/);
    expect(checkItemDetailLabels("space: Room Needed")).toBeNull();
    expect(checkItemDetailLabels("stock: x")).toMatch(/capacity/);
    expect(readFileSync("src/app/rentals/[item]/page.tsx", "utf8")).toContain("itemDetailRows(");
  });
});
