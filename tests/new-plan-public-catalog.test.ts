import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PRIVATE_ITEM_KEYS, PUBLIC_ITEM_KEYS, publicItemColumns, toPublicItem } from "@/lib/public-catalog";
import { onlineBookingMode, phase1Locked } from "@/lib/online-booking";
import { pickupOptions } from "@/lib/decided-alternatives";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-1 (NP-W23) public data guard and P1-2 (NP-W09) Phase 1 lock (Website-First p1, p4, p12; Dec 3, 2026). */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}
const PUBLIC = [...files("src/app").filter((f) => !/src\/app\/(admin|api)\//.test(f)), ...files("src/components/site")];

describe("P1-1: public pages never read private item fields", () => {
  it("the public columns have no private field", () => {
    expect(Object.keys(publicItemColumns).sort()).toEqual([...PUBLIC_ITEM_KEYS].sort());
    for (const k of PRIVATE_ITEM_KEYS) expect(PUBLIC_ITEM_KEYS as readonly string[]).not.toContain(k);
  });
  it("toPublicItem drops everything private", () => {
    const out = toPublicItem({ id: 1, categoryId: 2, name: "Castle", description: "d", dimensions: "15 by 15", priceCents: 10000, imageUrl: null, sortOrder: 0, quantity: 3, stockGroup: "maze", spokenDescription: "x", notes: "staff only" });
    expect(Object.keys(out).sort()).toEqual([...PUBLIC_ITEM_KEYS].sort());
    expect(JSON.stringify(out)).not.toMatch(/maze|staff only|quantity/);
  });
  it("no public page or website component selects whole item rows or private item columns", () => {
    const bad: string[] = [];
    for (const f of PUBLIC) {
      const src = readFileSync(f, "utf8");
      if (/select\(\)\s*\.from\(schema\.products\)/.test(src)) bad.push(`${f}: whole item rows`);
      // filtering on a private field (isNull, eq) is fine; reading it out is not
      const read = src.replace(/(isNull|isNotNull|eq|ne|gt|lt)\(schema\.products\.\w+/g, "");
      for (const k of PRIVATE_ITEM_KEYS.filter((k) => k !== "active")) if (new RegExp(`schema\\.products\\.${k}\\b|\\.p\\.${k}\\b`).test(read)) bad.push(`${f}: ${k}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("P1-2: the Phase 1 lock", () => {
  it("off by default: every switch works as set", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).sitePhase1Lock).toBe(false);
    expect(phase1Locked({})).toBe(false);
    expect(onlineBookingMode({ siteOnlineBooking: "preview" })).toBe("preview");
    expect(pickupOptions({ sitePickupOn: true }).on).toBe(true);
  });
  it("on: online booking and its pickup option are forced off", () => {
    const s = { sitePhase1Lock: true, siteOnlineBooking: "preview", sitePickupOn: true };
    expect(phase1Locked(s)).toBe(true);
    expect(onlineBookingMode(s)).toBe("off");
    expect(pickupOptions(s).on).toBe(false);
  });
});
