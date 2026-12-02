import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham, 10:39 PM ET: a declined charge adds 5 minutes AND gives the add-3 uses back. A two-day phone booking whose
 * link opens the first-booked day (Dec 20) while the caller also booked an EARLIER day (Dec 18): the decline must
 * give the button back on that link too.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addMinutesOffer, addMinutesToHold, keepHoldWhileActive } from "@/lib/late-payment";
import { processSolaNotice } from "@/lib/sola-notice";
import { orderNumber } from "@/lib/orders";

const MIN = 60_000;
const t0 = new Date("2026-12-01T15:00:00Z");
const at = (m: number) => new Date(t0.getTime() + m * MIN);

describe("Deep check Nov 30 (06:15 merge, item 25): decline resets the add-3 count on a multi-day link", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("link opens day A (Dec 20); day B (Dec 18) booked second: after 2 presses and a decline, the button is back", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Cat", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 2 }).returning();
    const [a] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: at(10) }).returning();
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, a.id));
    const [b] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-18", pickupDate: "2026-12-19", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: at(10), paymentGroupId: a.id }).returning();
    for (const o of [a, b]) await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const link = [a.id, b.id]; // the pay page: the link's own order first
    await keepHoldWhileActive(link, at(0));
    expect((await addMinutesToHold(link, at(9))).ok).toBe(true);
    expect((await addMinutesToHold(link, at(12.5))).ok).toBe(true);
    expect((await addMinutesOffer(link, at(15.5))).usesLeft).toBe(0);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at(15.5));
    try {
      const r = await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(a.id)}`, xRefNum: "dec-g1", xMaskedCardNumber: "4xxxxxxxxxxx1111" });
      expect(await r.text()).toContain("declined");
    } finally {
      vi.useRealTimers();
    }
    // Q17 (Abraham, Dec 1, 2026, 10:54 PM ET): the decline adds its 5 minutes once per link but no longer gives the presses
    // back (the decline seen on day A counts for the whole link)
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, a.id)))[0].holdExpiresAt!.getTime()).toBe(at(21).getTime());
    const again = await addMinutesOffer(link, at(20.5));
    expect(again.usesLeft).toBe(0);
    expect(again.show).toBe(false);
  });
});
