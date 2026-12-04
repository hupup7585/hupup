import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Delivery idea #1 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET): today's route on the phone, stops in
   order with a map link. Already built: the Delivery screen lists a driver's own stops in order (by time, or by hand
   with stopOrderOn), the First Stop and Next boxes with Google Maps and Waze, and the whole-day Google Maps links.
   Added: routeMapApps, which map buttons show ("google_waze" = today; Google, Waze, Apple Maps or all). Free links. */
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { appleTo, firstLeg, mapApps, nextLeg, type RouteStop } from "@/lib/delivery-route";

const stops: RouteStop[] = [
  { key: "1-delivery", address: "12 Forest Road, Monroe, NY", label: "Drop off · Klein", done: false },
  { key: "2-delivery", address: "5 Main Street, Kiryas Joel, NY", label: "Drop off · Weiss", done: false },
];

describe("Delivery idea #1: map buttons on each stop", () => {
  it("today to start: Google Maps and Waze", () => {
    expect(SETTING_DEFAULTS.routeMapApps).toBe("google_waze");
    expect(mapApps(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toEqual(["google", "waze"]);
    expect(mapApps({})).toEqual(["google", "waze"]);
    expect(mapApps({ routeMapApps: "bing" })).toEqual(["google", "waze"]);
  });
  it("each choice: one app, or all three; checked in Admin", () => {
    expect(mapApps({ routeMapApps: "google" })).toEqual(["google"]);
    expect(mapApps({ routeMapApps: "waze" })).toEqual(["waze"]);
    expect(mapApps({ routeMapApps: "apple" })).toEqual(["apple"]);
    expect(mapApps({ routeMapApps: "all" })).toEqual(["google", "waze", "apple"]);
    expect(validateConfig(configDef("routeMapApps")!, "all")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("routeMapApps")!, "bing")).toMatchObject({ ok: false });
  });
  it("Apple Maps links: driving, from the stop the driver is at (or from the phone for the first stop)", () => {
    expect(appleTo("5 Main Street")).toBe("https://maps.apple.com/?daddr=5+Main+Street&dirflg=d");
    const next = nextLeg(stops, 0, null)!;
    expect(next.apple).toBe("https://maps.apple.com/?saddr=12+Forest+Road%2C+Monroe%2C+NY&daddr=5+Main+Street%2C+Kiryas+Joel%2C+NY&dirflg=d");
    expect(firstLeg(stops)!.apple).toBe("https://maps.apple.com/?daddr=12+Forest+Road%2C+Monroe%2C+NY&dirflg=d");
  });
  it("the Delivery screen shows only the buttons chosen", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("const apps = mapApps(");
    expect(page).toContain('<LegLinks leg={first} prefix="First stop" apps={apps} />');
    expect(page).toContain("{apps.map((a) => (");
  });
});
