import { describe, expect, it } from "vitest";
import { SCREENS } from "@/lib/ivr/screens";
import { AREA_ORDER, areaOf, screensInCallerOrder, searchScreens } from "@/lib/ivr/screen-order";

/* New plan 3A item 2 (Abraham, Dec 2, 2026): screens by extension in main-menu key order, in caller order, with a
   search by plain name, code name or any word a screen says. Admin only. */
describe("Phone screens: caller order and search", () => {
  it("lists every screen exactly once", () => {
    const all = screensInCallerOrder().flatMap(([, ids]) => ids);
    expect(all.sort()).toEqual(Object.keys(SCREENS).sort());
  });

  it("puts the extensions in main-menu key order, Main menu first", () => {
    const areas = screensInCallerOrder().map(([a]) => a);
    expect(areas[0]).toBe("Main menu");
    const known = areas.filter((a) => (AREA_ORDER as readonly string[]).includes(a));
    expect(known).toEqual([...known].sort((a, b) => AREA_ORDER.indexOf(a as never) - AREA_ORDER.indexOf(b as never)));
  });

  it("files the bookings menu under Key 1 and starts Key 1 with it, then the categories before the cart", () => {
    expect(areaOf("book")).toBe("Key 1: Bookings");
    expect(areaOf("hours")).toBe("Key 7: Hours");
    const key1 = screensInCallerOrder().find(([a]) => a === "Key 1: Bookings")![1];
    expect(key1[0]).toBe("book");
    expect(key1.indexOf("cats")).toBeLessThan(key1.indexOf("cart"));
    expect(key1.indexOf("cart")).toBeLessThan(key1.indexOf("terms"));
  });

  it("finds a screen by its code name, its plain name, or a word it says", () => {
    expect(searchScreens("cart")).toContain("cart");
    expect(searchScreens("CATALOG")).toContain("catalog");
    expect(searchScreens("")).toHaveLength(Object.keys(SCREENS).length);
    expect(searchScreens("zzqq-not-a-word")).toEqual([]);
  });
});

describe("Phone screens: Draft or Live per screen (3A item 5)", () => {
  it("marks a screen Draft when it or its menu layout has draft changes, else Live", async () => {
    const { screenHasDraft } = await import("@/lib/ivr/screen-order");
    const { layoutIdFor } = await import("@/lib/ivr/menu-editor");
    expect(screenHasDraft("cart", [])).toBe(false);
    expect(screenHasDraft("cart", ["cart"])).toBe(true);
    expect(screenHasDraft("book", [layoutIdFor("book")])).toBe(true);
    expect(screenHasDraft("menu", ["cart"])).toBe(false);
  });

  it("the screens pages show the badge, Make Live / Discard Draft, and the draft's Twilio instructions", async () => {
    const { readFileSync } = await import("node:fs");
    const detail = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(detail).toContain("Draft, Not on the Phone Line");
    expect(detail).toContain("data-screen-test-draft-xml");
    const banner = readFileSync("src/app/admin/(app)/phone/screens/DraftBanner.tsx", "utf8");
    expect(banner).toContain(">Make Live<");
    expect(banner).toContain(">Discard Draft<");
  });
});

describe("Phone screens: where callers come from and go next (3A item 3f)", () => {
  it("the generated map is current and consistent both ways", async () => {
    const { execFileSync } = await import("node:child_process");
    execFileSync("node", ["scripts/screen-reach.mjs", "--check"]);
    const { SCREEN_GRAPH } = await import("@/lib/ivr/screen-graph.generated");
    expect(Object.keys(SCREEN_GRAPH).sort()).toEqual(Object.keys(SCREENS).sort());
    for (const [s, g] of Object.entries(SCREEN_GRAPH)) for (const n of g.next) expect(SCREEN_GRAPH[n].from).toContain(s);
    expect(SCREEN_GRAPH.menu.next).toEqual(expect.arrayContaining(["book", "catalog", "hours"]));
    expect(SCREEN_GRAPH.hours.from).toContain("menu");
  });

  it("each screen page links them", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("data-screen-links");
  });
});
