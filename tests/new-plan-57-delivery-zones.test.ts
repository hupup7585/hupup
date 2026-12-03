import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* New plan item 57 (Abraham, Dec 2, 2026): delivery zones as a list. Off and keep, reorder, the prices each zone uses,
   the map link, the 10 meters and the counties. Empty = exactly today (R5). */
import { DELIVERY_MAP_KML, ON_LINE_METERS, areaAt, isLocalArea, zoneKind, type DeliveryArea } from "@/lib/delivery-areas";
import { applyZoneList, applyZoneOp, checkMapUrlSetting, countiesOf, countyCodeOf, lineMetersOf, mapKmlUrl, parseZoneList, zonesForAdmin, EMPTY_ZONE_LIST } from "@/lib/delivery-zone-list";
import { SETTING_DEFAULTS } from "@/lib/settings";

const sq = (x: number, y: number, s = 1): [number, number][] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const local: DeliveryArea = { id: "Local#0", mapName: "Local", name: "Kiryas Joel", priceCents: 1000, polygons: [sq(0, 0)] };
const monroe: DeliveryArea = { id: "Monroe#0", mapName: "Monroe", name: "Monroe", priceCents: 1500, polygons: [sq(0.5, 0)] };
const chester: DeliveryArea = { id: "Chester#0", mapName: "Chester", name: "Chester", priceCents: 1500, polygons: [sq(0.8, 0)] };
const areas = [local, monroe, chester];

describe("today, with nothing set (R5)", () => {
  it("every zone on, in map order, Local with the Kiryas Joel prices", () => {
    expect(SETTING_DEFAULTS.deliveryZoneList).toBe("");
    expect(SETTING_DEFAULTS.zoneLineMeters).toBe("10");
    expect(applyZoneList(areas, "")).toEqual(areas);
    expect(zoneKind(local)).toBe("local");
    expect(zoneKind(monroe)).toBe("area");
    expect(lineMetersOf(SETTING_DEFAULTS.zoneLineMeters)).toBe(ON_LINE_METERS);
    expect(countiesOf("")).toEqual(["36071"]);
    expect(mapKmlUrl("", DELIVERY_MAP_KML)).toBe(DELIVERY_MAP_KML);
  });
});

describe("the Owner's list", () => {
  it("a zone turned off is kept but not used", () => {
    const list = JSON.stringify({ zones: { "Monroe#0": { off: true } }, order: [] });
    expect(applyZoneList(areas, list).map((a) => a.id)).toEqual(["Local#0", "Chester#0"]);
    expect(zonesForAdmin(areas, list).find((a) => a.id === "Monroe#0")?.off).toBe(true);
    // a house only in Monroe is now outside every zone
    expect(areaAt(0.6, 0.5, applyZoneList([monroe], list))).toBeNull();
  });
  it("a zone can use the Kiryas Joel prices", () => {
    const z = applyZoneList(areas, JSON.stringify({ zones: { "Monroe#0": { group: "kj" } } }));
    expect(isLocalArea(z.find((a) => a.id === "Monroe#0")!)).toBe(true);
    expect(zoneKind(z.find((a) => a.id === "Monroe#0")!)).toBe("local");
  });
  it("reorder decides which zone wins when a house is in two (Kiryas Joel prices still first)", () => {
    const at: [number, number] = [0.9, 0.5]; // in Monroe and Chester
    expect(areaAt(...at, applyZoneList([monroe, chester], ""))?.id).toBe("Monroe#0");
    const moved = applyZoneOp(EMPTY_ZONE_LIST, { op: "move", id: "Chester#0", dir: -1, ids: ["Monroe#0", "Chester#0"] });
    expect(moved.ok).toBe(true);
    if (moved.ok) expect(areaAt(...at, applyZoneList([monroe, chester], JSON.stringify(moved.value)))?.id).toBe("Chester#0");
    expect(applyZoneOp(EMPTY_ZONE_LIST, { op: "move", id: "Monroe#0", dir: -1, ids: ["Monroe#0", "Chester#0"] }).ok).toBe(false);
  });
  it("the line distance and the counties", () => {
    expect(lineMetersOf("25")).toBe(25);
    expect(lineMetersOf("500")).toBe(10);
    expect(countiesOf("36071\n36087")).toEqual(["36071", "36087"]);
    expect(countyCodeOf("Rockland County", "New York")).toBe("36087");
    expect(countyCodeOf("Orange", "NY")).toBe("36071");
    expect(countyCodeOf("Orange County", "California")).toBe("other");
  });
  it("only a Google My Maps link can be the map", () => {
    expect(checkMapUrlSetting("https://evil.example.com/x.kml")).not.toBeNull();
    expect(checkMapUrlSetting("https://www.google.com/maps/d/edit?mid=abc123&usp=sharing")).toBeNull();
    expect(mapKmlUrl("https://www.google.com/maps/d/viewer?mid=abc123", DELIVERY_MAP_KML)).toBe("https://www.google.com/maps/d/kml?mid=abc123&forcekml=1");
    expect(parseZoneList(JSON.stringify({ zones: { a: { group: "cheap" } } })).ok).toBe(false);
  });
  it("wired into the quote and Admin, Owner only, with Undo", () => {
    const d = readFileSync("src/lib/delivery-areas.ts", "utf8");
    expect(d).toContain("applyZoneList(savedAreas(s.deliveryAreas), extra.deliveryZoneList)");
    expect(d).toContain("countiesOf(extra.deliveryCounties)");
    const a = readFileSync("src/app/admin/(app)/delivery-settings/area-actions.ts", "utf8");
    for (const f of ["moveZoneAction", "saveZoneMapAction", "undoZoneAction"]) expect(a).toMatch(new RegExp(`export async function ${f}\\(.*\\{\\n  const owner = await requireOwner\\("[^"]+"\\);`));
  });
});
