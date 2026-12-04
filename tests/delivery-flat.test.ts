import { beforeAll, describe, expect, it, vi } from "vitest";

/* Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET): ONE flat delivery charge per booking.
   Bounce houses KJ $10 / outside $15; laser tag KJ $15 / outside $20 (wins with other items); ocean balls free;
   paddle boats: the first boat KJ $10 / outside $15 (or the booking's charge with other items), + $5 per extra boat;
   the 4th Sunday is NOT doubled; Owner setting "Add $5 for each extra item" (off by default). */
const h = vi.hoisted(() => ({ kind: "local" as "local" | "area", session: { callSid: "CAflat", fromNumber: "+18455550919", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => (h.kind === "local" ? { ok: true, zone: "Kiryas Joel", feeCents: 1000, kind: "local" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { db, schema } from "@/lib/db";
import { flatDelivery, type DeliveryKind } from "@/lib/delivery-flat";
import { quoteBooking } from "@/lib/order-pricing";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const n = (c: Partial<Record<DeliveryKind, number>>) => ({ bounce: 0, laser: 0, paddle: 0, ocean: 0, ...c });
const D = {}; // Abraham's default prices
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAflat" }, callSid: "CAflat", from: "+18455550919" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");

const P: Record<string, number> = {};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cats = await db
    .insert(schema.categories)
    .values([
      { name: "Jumping Balloons", sortOrder: 1, active: true },
      { name: "Laser Tag", sortOrder: 2, active: true },
      { name: "Paddle Boats", sortOrder: 3, active: true },
      { name: "Ocean Balls", sortOrder: 4, active: true },
    ])
    .returning();
  const id = (name: string) => cats.find((c) => c.name === name)!.id;
  const prods = await db
    .insert(schema.products)
    .values([
      { categoryId: id("Jumping Balloons"), name: "Castle", priceCents: 10000, quantity: 9, active: true },
      { categoryId: id("Jumping Balloons"), name: "Slide", priceCents: 10000, quantity: 9, active: true },
      { categoryId: id("Laser Tag"), name: "6 Laser Guns", priceCents: 30000, quantity: 9, active: true },
      { categoryId: id("Paddle Boats"), name: "Paddle Boat", priceCents: 5000, quantity: 9, active: true },
      { categoryId: id("Ocean Balls"), name: "500 Ocean Balls", priceCents: 2000, quantity: 9, active: true },
    ])
    .returning();
  for (const p of prods) P[p.name] = p.id;
});

describe("the rule, every combination (Abraham's prices)", () => {
  it("bounce houses: KJ $10, outside $15, however many", () => {
    for (const k of [1, 2, 5]) {
      expect(flatDelivery(n({ bounce: k }), true, D).cents).toBe(1000);
      expect(flatDelivery(n({ bounce: k }), false, D).cents).toBe(1500);
    }
  });
  it("laser tag: KJ $15, outside $20, however many sets; with other items the laser price", () => {
    for (const k of [1, 3]) {
      expect(flatDelivery(n({ laser: k }), true, D).cents).toBe(1500);
      expect(flatDelivery(n({ laser: k }), false, D).cents).toBe(2000);
    }
    expect(flatDelivery(n({ laser: 1, bounce: 2 }), true, D).cents).toBe(1500);
    expect(flatDelivery(n({ laser: 1, bounce: 2, ocean: 1 }), false, D).cents).toBe(2000);
  });
  it("ocean balls: no delivery charge; with other items the others' price", () => {
    // P14 (Abraham, Dec 3, 2026, 9:27 PM; Admin "deliveryOceanAloneAsBalloon", on): balls only pay the jumping balloon delivery
    expect(flatDelivery(n({ ocean: 1 }), true, D).cents).toBe(1000);
    expect(flatDelivery(n({ ocean: 3 }), false, D).cents).toBe(1500);
    // switch off: free, as before
    expect(flatDelivery(n({ ocean: 1 }), true, { ...D, deliveryOceanAloneAsBalloon: false }).cents).toBe(0);
    expect(flatDelivery(n({ ocean: 3 }), false, { ...D, deliveryOceanAloneAsBalloon: false }).cents).toBe(0);
    expect(flatDelivery(n({ ocean: 1, bounce: 1 }), true, D).cents).toBe(1000);
    // phone audit (Dec 4, 2026): an Other item set to no delivery charge does not make the balls free
    expect(flatDelivery({ ...n({ ocean: 1 }), free: 1 }, true, D).cents).toBe(1000);
    expect(flatDelivery({ ...n({}), free: 2 }, true, D).cents).toBe(0);
  });
  it("two-zone fee: a booking of only items set to no delivery charge pays nothing (phone audit, Dec 4, 2026)", () => {
    const Z = { ...D, deliveryTwoZoneOnly: true, deliveryFeeKjCents: "1000", deliveryFeeAreaCents: "1500" };
    expect(flatDelivery({ ...n({}), free: 1 }, true, Z).cents).toBe(0);
    expect(flatDelivery({ ...n({ bounce: 1 }), free: 1 }, false, Z).cents).toBe(1500);
  });
  it("paddle boats: the first KJ $10 / outside $15, + $5 each extra (3 in KJ = $20; 2 with laser in KJ = $20)", () => {
    expect(flatDelivery(n({ paddle: 1 }), true, D).cents).toBe(1000);
    expect(flatDelivery(n({ paddle: 1 }), false, D).cents).toBe(1500);
    expect(flatDelivery(n({ paddle: 3 }), true, D).cents).toBe(2000);
    expect(flatDelivery(n({ paddle: 2 }), false, D).cents).toBe(2000);
    expect(flatDelivery(n({ paddle: 2, laser: 1 }), true, D).cents).toBe(2000);
    expect(flatDelivery(n({ paddle: 1, bounce: 1 }), true, D).cents).toBe(1000); // the first boat rides on the bounce house charge
    expect(flatDelivery(n({ paddle: 3, bounce: 1 }), false, D).cents).toBe(2500);
  });
  it("the extra-boat setting off: extra boats add nothing; another amount: that amount", () => {
    expect(flatDelivery(n({ paddle: 3 }), true, { deliveryExtraBoatOn: false }).cents).toBe(1000);
    expect(flatDelivery(n({ paddle: 3 }), true, { deliveryExtraBoatCents: "700" }).cents).toBe(2400);
  });
  it("\"Add $5 for each extra item\" (off by default): on, every item after the first adds it; ocean balls never; a boat uses the boat amount", () => {
    expect(flatDelivery(n({ bounce: 3 }), true, D).cents).toBe(1000);
    const on = { deliveryExtraItemOn: true };
    expect(flatDelivery(n({ bounce: 3 }), true, on).cents).toBe(2000);
    expect(flatDelivery(n({ bounce: 1, ocean: 2 }), true, on).cents).toBe(1000);
    expect(flatDelivery(n({ laser: 1, paddle: 2 }), true, on).cents).toBe(1500 + 500 + 500); // the first boat as an item, the second as an extra boat
    expect(flatDelivery(n({ bounce: 2 }), false, { deliveryExtraItemOn: true, deliveryExtraItemCents: "300" }).cents).toBe(1800);
  });
  it("every price comes from Admin", () => {
    const s = { deliveryBounceKjCents: "1100", deliveryLaserOutCents: "2500", deliveryPaddleKjCents: "900" };
    expect(flatDelivery(n({ bounce: 1 }), true, s).cents).toBe(1100);
    expect(flatDelivery(n({ laser: 1 }), false, s).cents).toBe(2500);
    expect(flatDelivery(n({ paddle: 1 }), true, s).cents).toBe(900);
  });
});

describe("the same price everywhere it is charged", () => {
  const quote = (items: [string, number][], eventDate = "2027-03-16") =>
    quoteBooking({ items: items.map(([name, qty]) => ({ productId: P[name], qty })), eventDate, thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" });
  it("New booking (and the pay link and invoices, which price through the same totals): the combinations", async () => {
    h.kind = "local";
    expect((await quote([["Castle", 1], ["Slide", 1]])).deliveryCents).toBe(1000);
    expect((await quote([["6 Laser Guns", 2], ["Castle", 1]])).deliveryCents).toBe(1500);
    expect((await quote([["500 Ocean Balls", 1]])).deliveryCents).toBe(1000); // P14: the jumping balloon delivery
    expect((await quote([["Paddle Boat", 3]])).deliveryCents).toBe(2000);
    expect((await quote([["Paddle Boat", 2], ["6 Laser Guns", 1]])).deliveryCents).toBe(2000);
    h.kind = "area";
    expect((await quote([["Castle", 2]])).deliveryCents).toBe(1500);
    expect((await quote([["6 Laser Guns", 1], ["500 Ocean Balls", 1]])).deliveryCents).toBe(2000);
  });
  it("the 4th Sunday is not doubled: a Sunday is priced like any day", async () => {
    h.kind = "local";
    expect((await quote([["Castle", 1]], "2027-03-21")).deliveryCents).toBe(1000);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).not.toMatch(/fourthSundayDelivery|deliveryFeeFor\(/);
  });
  it("tax is on the items and the delivery", async () => {
    h.kind = "local";
    const q = await quote([["Paddle Boat", 3]]);
    expect(q.deliveryCents).toBe(2000);
    // Q29 (Abraham, Dec 2, 2026): boats 1-2 at the boat's price ($50 here), boat 3 at $45
    expect(q.taxCents).toBe(Math.round((5000 + 5000 + 4500 + 2000) * Number(q.taxPercent) / 100));
  });
});

describe("the phone line after the address (no extras: one price; extra boats: the first and the extra amount)", () => {
  async function cart(items: [string, number][]) {
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-04-12", pickupDate: "2027-04-13", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    await db.insert(schema.orderItems).values(items.map(([name, qty]) => ({ orderId: o.id, productId: P[name], qty, unitPriceCents: 1000 })));
    h.session.data = { dayOrderIds: [o.id], address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: "+18455550919" };
  }
  it("bounce + laser: the laser price, one line", async () => {
    h.kind = "local";
    await cart([["Castle", 1], ["6 Laser Guns", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 15 dollars.");
  });
  it("ocean balls only: free delivery, said as the one price", async () => {
    await cart([["500 Ocean Balls", 1]]);
    expect(said(await call("addr-price"))).toContain("delivery to Monroe New York is");
  });
  it("2 paddle boats: the first and the second; 3: the first and each additional", async () => {
    // the per-item lines before "say only the total" (Abraham, Dec 3, 2026, 11:10 PM ET; its own test: delivery-only-total)
    await (await import("@/lib/settings")).saveSetting("deliveryOnlyTotal" as never, false as never);
    h.kind = "local";
    await cart([["Paddle Boat", 2]]);
    expect(said(await call("addr-price"))).toContain("is 10 dollars for the first item, and 5 dollars for the second item.");
    await cart([["Paddle Boat", 3]]);
    expect(said(await call("addr-price"))).toContain("is 10 dollars for the first item, and 5 dollars for each additional item.");
    await cart([["Paddle Boat", 2], ["6 Laser Guns", 1]]);
    expect(said(await call("addr-price"))).toContain("is 15 dollars for the first item, and 5 dollars for the second item.");
  });
  it("an Admin price change is spoken and charged at once", async () => {
    h.kind = "area";
    await saveSetting("deliveryBounceOutCents" as never, "1700" as never);
    await cart([["Castle", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 17 dollars.");
    await saveSetting("deliveryBounceOutCents" as never, "1500" as never);
  });

  // WF-31 (Main's plan, Dec 3, 2026): "One Two-Zone Delivery Fee for Every Booking", Off to start
  it("WF-31: two-zone switch Off = today; On = one $10 Kiryas Joel / $15 Nearby Towns fee on the phone, New Booking and POS totals", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const { configDef } = await import("@/lib/config-registry");
    expect(SETTING_DEFAULTS.deliveryTwoZoneOnly).toBe(false);
    expect(configDef("deliveryTwoZoneOnly")).toMatchObject({ mode: "edit", type: "bool", group: "Delivery" });
    const quote = (items: [string, number][]) => quoteBooking({ items: items.map(([name, qty]) => ({ productId: P[name], qty })), eventDate: "2027-03-16", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" });
    // Off: laser tag in Kiryas Joel pays $15 (today)
    h.kind = "local";
    expect(flatDelivery(n({ laser: 1 }), true, D).cents).toBe(1500);
    expect((await quote([["6 Laser Guns", 1]])).deliveryCents).toBe(1500);
    await cart([["6 Laser Guns", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 15 dollars.");
    // On: one fee by zone, whatever the items
    const ON = { deliveryTwoZoneOnly: true };
    expect(flatDelivery(n({ laser: 1 }), true, ON).cents).toBe(1000);
    expect(flatDelivery(n({ laser: 2, paddle: 3, bounce: 1 }), false, ON)).toEqual({ cents: 1500, baseCents: 1500, extras: 0, extraCents: 0, itemExtrasCents: 0 });
    expect(flatDelivery(n({ ocean: 1 }), true, ON).cents).toBe(1000);
    // open question for Abraham, built as a choice (Off = the zone fee): ocean balls only stays free
    expect(SETTING_DEFAULTS.deliveryTwoZoneOceanFree).toBe(false);
    expect(flatDelivery(n({ ocean: 2 }), false, { ...ON, deliveryTwoZoneOceanFree: true }).cents).toBe(0);
    expect(flatDelivery(n({ ocean: 1, bounce: 1 }), false, { ...ON, deliveryTwoZoneOceanFree: true }).cents).toBe(1500);
    expect(flatDelivery(n({ ocean: 1 }), true, { deliveryTwoZoneOceanFree: true, deliveryOceanAloneAsBalloon: false }).cents).toBe(0); // two-zone off: today (P14 off)
    expect(flatDelivery(n({ laser: 1 }), true, { ...ON, deliveryFeeKjCents: "1200" }).cents).toBe(1200); // the Admin zone price
    await saveSetting("deliveryTwoZoneOnly" as never, true as never);
    try {
      expect((await quote([["6 Laser Guns", 1]])).deliveryCents).toBe(1000);
      expect((await quote([["Paddle Boat", 3]])).deliveryCents).toBe(1000);
      await cart([["6 Laser Guns", 1]]);
      expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 10 dollars.");
      h.kind = "area";
      expect((await quote([["6 Laser Guns", 1], ["Paddle Boat", 2]])).deliveryCents).toBe(1500);
    } finally {
      await saveSetting("deliveryTwoZoneOnly" as never, false as never);
    }
    const { readFileSync } = await import("node:fs");
    // the website: the per-item list while Off; while On, the Owner's own words ({kj} {area}) or no list at all
    const { twoZoneChargeLines, deliveryChargeLines } = await import("@/lib/site-copy");
    expect(twoZoneChargeLines("", 1000, 1500)).toEqual({ title: "", lines: [] });
    expect(twoZoneChargeLines("Delivery:\nKiryas Joel {kj}, nearby towns {area}.\n", 1000, 1250)).toEqual({ title: "Delivery:", lines: ["Kiryas Joel $10, nearby towns $12.50."] });
    expect(deliveryChargeLines({ bounce: { kj: 1000, out: 1500 }, laser: { kj: 1500, out: 2000 }, paddle: { kj: 1000, out: 1500 }, extraBoat: 500 }).lines[1]).toContain("Laser tag: $15");
    const site = readFileSync("src/lib/site-content.ts", "utf8");
    expect(site).toContain("twoZoneChargeLines(ds.deliveryTwoZoneSiteWords");
    // Admin > Delivery settings tells staff the per-item prices are not used while it is on
    expect(readFileSync("src/app/admin/(app)/delivery-settings/page.tsx", "utf8")).toContain("data-two-zone-note");
    // POS and saved orders price through the same order-pricing path (bookingDeliveryCents -> bookingFlatDelivery)
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain("ensurePriced");
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toContain("bookingFlatDelivery(lines");
  });
});
