import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parsePlaces, placesOn, routeStart } from "@/lib/storage-places";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check A-34 (Abraham, Dec 2, 2026, 8:40 PM ET): a second storage place. Off until two places are set. */
const st = { stockAddress: "1 Stock Rd, Monroe NY", storagePlaces: "Garage A: 10 First St, Kiryas Joel NY\nGarage B: 20 Second St, Monroe NY\nno address line" };
describe("A-34: storage places", () => {
  it("default: off, the route starts at the stock address (today)", () => {
    const D: Record<string, unknown> = { ...(SETTING_DEFAULTS as Record<string, unknown>), stockAddress: "1 Stock Rd, Monroe NY" };
    expect(D.storagePlaces).toBe("");
    expect(placesOn(D)).toBe(false);
    expect(routeStart(D, "Garage A")).toEqual({ address: "1 Stock Rd, Monroe NY", place: null });
    expect(placesOn({ ...D, storagePlaces: "Only One: 5 Main St" })).toBe(false); // one place = still off
  });
  it("two places: parsed, the chosen one starts the route (the first when none is chosen)", () => {
    expect(parsePlaces(st.storagePlaces)).toEqual([{ name: "Garage A", address: "10 First St, Kiryas Joel NY" }, { name: "Garage B", address: "20 Second St, Monroe NY" }]);
    expect(routeStart(st, "garage b")).toEqual({ address: "20 Second St, Monroe NY", place: "Garage B" });
    expect(routeStart(st, null)).toEqual({ address: "10 First St, Kiryas Joel NY", place: "Garage A" });
  });
  it("Deliveries and Equipment Units use it", () => {
    const d = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(d).toContain("places.routeStart(placeSt, sp.from)");
    expect(d).toContain("data-route-places");
    expect(readFileSync("src/app/admin/(app)/units/page.tsx", "utf8")).toContain('list="storage-places"');
  });
});
