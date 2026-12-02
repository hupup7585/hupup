import { describe, expect, it, vi } from "vitest";

/* Phone work board, website item 4 (Nov 29, 2026): the website's delivery charges list follows Admin > Delivery
   settings; at today's prices it is exactly Abraham's approved list (Nov 27, 2026, 10:30 AM ET). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { DELIVERY_CHARGES, deliveryChargeLines } from "@/lib/site-copy";
import { flatPrices } from "@/lib/delivery-flat";

describe("website delivery charges from Admin", () => {
  it("today's prices: word for word Abraham's approved list", () => {
    expect(deliveryChargeLines(flatPrices({}))).toEqual({ title: DELIVERY_CHARGES.title, lines: [...DELIVERY_CHARGES.lines] });
  });
  it("a price changed in Admin shows at once; cents only when there are cents", () => {
    const l = deliveryChargeLines(flatPrices({ deliveryBounceOutCents: "1750", deliveryLaserKjCents: "1600", deliveryExtraBoatCents: "600" })).lines;
    expect(l[0]).toBe("Bounce houses: $10 in Kiryas Joel, $17.50 outside Kiryas Joel.");
    expect(l[1]).toBe("Laser tag: $16 in Kiryas Joel, $20 outside Kiryas Joel.");
    expect(l[2]).toBe("Paddle boats: $10 in Kiryas Joel, $15 outside, plus $6 for each extra boat.");
  });
  it("extra boats switched off: no 'plus' part", () => {
    expect(deliveryChargeLines(flatPrices({ deliveryExtraBoatOn: false })).lines[2]).toBe("Paddle boats: $10 in Kiryas Joel, $15 outside.");
  });
  it("the home page reads it from the saved settings", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("deliveryBounceKjCents" as never, "1200" as never);
    const { getSiteContent } = await import("@/lib/site-content");
    expect((await getSiteContent()).deliveryCharges.lines[0]).toBe("Bounce houses: $12 in Kiryas Joel, $15 outside Kiryas Joel.");
    await saveSetting("deliveryBounceKjCents" as never, "1000" as never);
    const { readFileSync } = await import("node:fs");
    // the home page's Service Area (ServiceAreaC) shows no prices since Abraham's Nov 30, 11:16 PM ET revert; Option A (sample page) still does
    expect(readFileSync("src/components/site/ServiceArea.tsx", "utf8")).toContain("(c.deliveryCharges ?? DELIVERY_CHARGES).lines.map(");
  });
});
