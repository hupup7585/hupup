import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { setupPriceFor, withSetupOptions, setupTempActive } from "@/lib/setup-addon";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check AD-01 (Abraham, Dec 2, 2026, 6:55 PM ET: "Make for now setup $150"). Default: today's $90 / $35 / $15. */
const svc = { name: "Setup", priceCents: 9000, additionalCents: 3500, outsideKjExtraCents: 1500 };
const price = (st: Record<string, unknown>, items: number, inKj: boolean, now = new Date("2026-12-03T17:00:00Z")) => setupPriceFor(withSetupOptions(svc, st, now), items, inKj);
const D = SETTING_DEFAULTS as Record<string, unknown>;

describe("AD-01: Setup price options", () => {
  it("default: today's price, 1/2/3 items in and outside Kiryas Joel", () => {
    expect([D.setupTempPrice, D.setupTempUntil, D.setupPriceMode]).toEqual(["", "", "tiered"]);
    expect([1, 2, 3].map((n) => price(D, n, true))).toEqual([9000, 12500, 16000]);
    expect([1, 2, 3].map((n) => price(D, n, false))).toEqual([10500, 14000, 17500]);
  });
  it("(b)/(e) $150 for everyone, the $35 tier for the rest", () => {
    const st = { ...D, setupTempPrice: "150" };
    expect([1, 2, 3].map((n) => price(st, n, true))).toEqual([15000, 18500, 22000]);
    expect([1, 2, 3].map((n) => price(st, n, false))).toEqual([16500, 20000, 23500]);
  });
  it("(d) flat $150 whatever the item count", () => {
    const st = { ...D, setupTempPrice: "$150", setupPriceMode: "flat" };
    expect([1, 2, 3].map((n) => price(st, n, true))).toEqual([15000, 15000, 15000]);
    expect([1, 2, 3].map((n) => price(st, n, false))).toEqual([16500, 16500, 16500]);
  });
  it("(c) an end date: the Services price comes back by itself after it (Eastern)", () => {
    const st = { ...D, setupTempPrice: "150", setupTempUntil: "2026-12-03" };
    expect(price(st, 1, true, new Date("2026-12-04T04:30:00Z"))).toBe(15000); // 11:30 PM Dec 3 Eastern
    expect(price(st, 1, true, new Date("2026-12-04T05:01:00Z"))).toBe(9000); // 12:01 AM Dec 4 Eastern
    const timed = { ...st, setupTempUntil: "2026-12-03T18:00" };
    expect(price(timed, 2, true, new Date("2026-12-03T22:59:00Z"))).toBe(18500);
    expect(price(timed, 2, true, new Date("2026-12-03T23:01:00Z"))).toBe(12500);
  });
  it("a bad price or end date is ignored; other services are never changed", () => {
    expect(setupTempActive({ setupTempPrice: "abc" })).toBeNull();
    expect(setupTempActive({ setupTempPrice: "150", setupTempUntil: "next week" })).toBeNull();
    expect(withSetupOptions({ name: "Extra hour", priceCents: 2000, additionalCents: null }, { setupTempPrice: "150", setupPriceMode: "flat" })).toEqual({ name: "Extra hour", priceCents: 2000, additionalCents: null });
  });
  it("every place that prices a Setup line uses the options", () => {
    expect(readFileSync("src/lib/setup-addon.ts", "utf8")).toContain("return withSetupOptions(base, await setupSettings()); // AD-01");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("m.setupPriceFor(m.withSetupOptions(");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/services-actions.ts", "utf8")).toContain("setupPriceFor(withSetupOptions(");
  });
});
