import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DELIVERY_CHARGES } from "@/lib/site-copy";
import { deliveryChargesFor } from "@/lib/site-delivery-charges";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Phone work board, website item 4 (Nov 29, 2026): the website's delivery charges list follows Admin > Delivery settings.
   With today's prices the words are exactly Abraham's approved sentences. */
describe("website delivery charges list (board website 4)", () => {
  it("today's prices: word for word the approved list", () => {
    expect(deliveryChargesFor(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toEqual({ title: DELIVERY_CHARGES.title, lines: [...DELIVERY_CHARGES.lines] });
  });
  it("a price changed in Admin changes the site (dollars and cents shown the same way)", () => {
    const s = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), deliveryBounceKjCents: "1200", deliveryLaserOutCents: "2250", deliveryExtraBoatCents: "700" };
    const { lines } = deliveryChargesFor(s);
    expect(lines[0]).toBe("Bounce houses: $12 in Kiryas Joel, $15 outside Kiryas Joel.");
    expect(lines[1]).toBe("Laser tag: $15 in Kiryas Joel, $22.50 outside Kiryas Joel.");
    expect(lines[2]).toBe("Paddle boats: $10 in Kiryas Joel, $15 outside, plus $7 for each extra boat.");
  });
  it("extra-boat charge switched off in Admin: that part is left out, no other words", () => {
    const s = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), deliveryExtraBoatOn: false };
    expect(deliveryChargesFor(s).lines[2]).toBe("Paddle boats: $10 in Kiryas Joel, $15 outside.");
  });
  it("both website service area layouts show the list from Admin, not the fixed copy", () => {
    for (const f of ["src/components/site/ServiceAreaC.tsx", "src/components/site/ServiceArea.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("c.deliveryCharges.lines.map(");
      expect(src, f).not.toContain("DELIVERY_CHARGES.");
    }
  });
});
