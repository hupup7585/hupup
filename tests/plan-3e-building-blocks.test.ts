import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BLOCKS } from "@/lib/building-blocks";
import { PHONE_TIMERS } from "@/lib/ivr/timers";
import { SCREENS } from "@/lib/ivr/screens";

/* New plan 3E (Abraham, Dec 2, 2026): a Building blocks page, one row per kind of step today, with its settings and
   the screens that use it. */
describe("Building blocks", () => {
  it("has the plan's 21 kinds, each explained", () => {
    expect(BLOCKS).toHaveLength(21);
    for (const b of BLOCKS) expect(b.what.length).toBeGreaterThan(20);
  });
  it("every setting named is a real phone timer", () => {
    const keys = new Set(PHONE_TIMERS.map((t) => t.key));
    for (const b of BLOCKS) for (const k of b.timers) expect(keys.has(k), `${b.name}: ${k}`).toBe(true);
  });
  it("every screen it lists exists, and the common blocks find screens", () => {
    const all = Object.keys(SCREENS);
    for (const b of BLOCKS) for (const s of b.screens(all)) expect(all).toContain(s);
    for (const name of ["Play lines", "Wait for one key", "Take payment", "Read the cart and total", "Hours reading (key 7)"]) expect(BLOCKS.find((b) => b.name === name)!.screens(all).length, name).toBeGreaterThan(0);
  });
  it("the page is Owner only, filed under Phone screens and linked from it", () => {
    expect(readFileSync("src/app/admin/(app)/phone/screens/building-blocks/page.tsx", "utf8")).toContain("await requireOwner()");
    expect(readFileSync("src/lib/permissions.ts", "utf8")).toContain('["/admin/phone/screens/building-blocks", "/admin/phone/screens"]');
    expect(readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8")).toContain('href="/admin/phone/screens/building-blocks"');
  });
});
