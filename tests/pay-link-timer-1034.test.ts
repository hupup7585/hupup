import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The payment-link timer (Abraham, Nov 30, 2026, 10:34 PM ET, his words): "Once they start the payment process, the
 * timer restarts with 5 minutes more, to give them time to pay easily without pressure. If it is running out of time,
 * give them an option to add 3 minutes more. If you see the payment is declined, add 5 minutes more, so they do not run
 * out between paying." 10:38 PM: the add-3 button at most 2 times per link (Admin setting). 10:39 PM: a decline adds 5
 * minutes AND gives the 2 uses back. Every change is logged on the order. Admin settings 5 / 3 / 2 / 1 / 5.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addMinutesOffer, addMinutesToHold, holdAfterDecline, holdEnded, holdForCardPage, keepHoldWhileActive, payTimer } from "@/lib/late-payment";
import { processSolaNotice } from "@/lib/sola-notice";
import { orderNumber } from "@/lib/orders";

const MIN = 60_000;
const t0 = new Date("2026-12-01T15:00:00Z");
const at = (m: number) => new Date(t0.getTime() + m * MIN);
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const end = async (id: number) => ((await get(id)).holdExpiresAt!.getTime() - t0.getTime()) / MIN;
const logs = async (id: number, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, action)));

async function order(holdMin = 10) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", holdExpiresAt: at(holdMin) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}

describe("payment-link timer (10:34, 10:38, 10:39 PM ET)", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("the Admin settings start at 5 / 3 / 2 uses / 1 minute warning / 10 (Dec 2, 2026), button on (Abraham approved its words, 12:19 AM ET)", async () => {
    await db.delete(schema.appSettings).where(eq(schema.appSettings.key, "payDeclineMinutes")); // nothing set: the default
    expect(await payTimer()).toEqual({ start: 5, add: 3, maxUses: 2, warn: 1, decline: 10, buttonOn: true, eachTime: false }); // item 60: once per link (as before) // on: words approved Nov 30, 12:19 AM ET
  });

  it("start paying resets to 5 minutes (never shorter), logged on the order", async () => {
    const id = await order(10);
    await keepHoldWhileActive([id], at(1));
    expect(await end(id)).toBe(10); // opening adds nothing any more
    await holdForCardPage([id], at(8));
    expect(await end(id)).toBe(13);
    expect((await logs(id, "order.hold_extended")).length).toBe(1);
    await holdForCardPage([id], at(8.5)); // Q17 (Abraham, Dec 1, 10:54 PM ET): once per link, pressing again adds nothing
    expect(await end(id)).toBe(13);
  });

  it("add 3 minutes: offered only with 1 minute or less left, at most 2 times; a third press is not offered", async () => {
    const id = await order(10);
    await keepHoldWhileActive([id], at(0));
    expect((await addMinutesOffer([id], at(8))).show).toBe(false); // 2 minutes left: not yet
    expect((await addMinutesToHold([id], at(8))).ok).toBe(false);
    expect((await addMinutesOffer([id], at(9))).show).toBe(true);
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true);
    expect(await end(id)).toBe(13);
    expect((await addMinutesToHold([id], at(12.5))).ok).toBe(true);
    expect(await end(id)).toBe(16);
    const third = await addMinutesOffer([id], at(15.5));
    expect(third).toMatchObject({ show: false, usesLeft: 0 });
    expect((await addMinutesToHold([id], at(15.5))).ok).toBe(false);
    expect(await end(id)).toBe(16);
    expect((await logs(id, "order.hold_add_minutes")).length).toBe(2);
  });

  it("a declined card adds 5 minutes right away, once per link; Q17: the 2 uses are not given back", async () => {
    const id = await order(10);
    await keepHoldWhileActive([id], at(0));
    await addMinutesToHold([id], at(9));
    await addMinutesToHold([id], at(12));
    expect((await addMinutesOffer([id], at(15.5))).show).toBe(false);
    await holdAfterDecline([id], "ref-1", at(15.5));
    expect(await end(id)).toBe(21);
    expect((await logs(id, "order.hold_add_reset")).length).toBe(1);
    await holdAfterDecline([id], "ref-1", at(15.6)); // the same notice again: nothing more
    expect(await end(id)).toBe(21);
    const again = await addMinutesOffer([id], at(20.5));
    expect(again).toMatchObject({ show: false, usesLeft: 0 });
    expect((await addMinutesToHold([id], at(20.5))).ok).toBe(false);
    await holdAfterDecline([id], "ref-2", at(20.6)); // a second decline: nothing more
    expect(await end(id)).toBe(21);
  });

  it("Sola's declined notice adds the 5 minutes (whole notice path)", async () => {
    const id = await order(10);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at(9));
    try {
      const r = await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "dec-77", xMaskedCardNumber: "4xxxxxxxxxxx1111" });
      expect(await r.text()).toContain("declined");
      expect(await end(id)).toBe(15);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an ended hold is never brought back; the hold is not released while the customer is on the card page", async () => {
    const id = await order(10);
    await holdForCardPage([id], at(11));
    await holdAfterDecline([id], "ref-2", at(11));
    expect((await addMinutesToHold([id], at(11))).ok).toBe(false);
    expect(await end(id)).toBe(10);
    const paying = await order(10);
    await holdForCardPage([paying], at(9.5)); // pressed pay with 30 seconds left
    expect(holdEnded(await get(paying), at(12))).toBe(false); // still held while they type the card
    expect(holdEnded(await get(paying), at(14.5))).toBe(true);
  });

  it("the button follows the Admin settings (max uses 1, button on)", async () => {
    await saveSetting("payAddMaxUses" as never, "1" as never, null, "test");
    await saveSetting("payAddButtonOn" as never, true as never, null, "test");
    expect((await payTimer()).buttonOn).toBe(true);
    const id = await order(10);
    await keepHoldWhileActive([id], at(0));
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true);
    expect((await addMinutesOffer([id], at(12.5))).show).toBe(false);
    await saveSetting("payAddMaxUses" as never, "2" as never, null, "test");
    await saveSetting("payAddButtonOn" as never, true as never, null, "test");
  });

  it("Abraham's approved words (12:19 AM ET), editable on Settings > Wording", async () => {
    const { ADD_TIME_WORDS, LINK_TEXT } = await import("@/lib/late-payment");
    expect(ADD_TIME_WORDS(3)).toBe("Need more time? Add 3 minutes");
    expect(LINK_TEXT.cardNote(10, 5)).toBe("This link holds your booking for 10 minutes. Once you start paying, you get 5 more minutes.");
    const { WORD_DEFS } = await import("@/lib/customer-words");
    expect(WORD_DEFS.find((d) => d.id === "paylink.startPaying")).toMatchObject({ text: "Once you start paying, you get {minutes} more minutes.", blanks: ["minutes"] });
    expect(WORD_DEFS.find((d) => d.id === "paylink.addTimeButton")).toMatchObject({ text: "Need more time? Add {minutes} minutes", blanks: ["minutes"] });
  });
});
