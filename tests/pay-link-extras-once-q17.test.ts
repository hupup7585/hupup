import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Q17 (Abraham, Tue Dec 1, 2026, 10:54 PM ET): the payment link's extras are given once per link and never restart when
 * the customer reopens the link: the +5 minutes on Agree and Pay, the add-3-minutes option (at most two times) and the
 * +5 after a decline. Reopening shows the time actually left. Before the second (last) add, the warning "This is the
 * last time to add 3 minutes." (approved 10:56 PM ET), editable on Settings > Wording. Base holds stay 10 phone / 25 Admin.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { LINK_TEXT, addMinutesOffer, addMinutesToHold, addTimeLastWarning, cardPageExtraGiven, holdAfterDecline, holdForCardPage, keepHoldWhileActive } from "@/lib/late-payment";
import { readFileSync } from "node:fs";
import { WORD_KEY, clearWordsCache, loadWords } from "@/lib/customer-words";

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
import { linkHoldMinutes, saveSetting } from "@/lib/settings";

// the customer reopens the link: the page's open step (it adds nothing)
const reopen = (id: number, m: number) => keepHoldWhileActive([id], at(m));

describe("Q17: hold extras once per link, never restarted by reopening", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("Agree and Pay +5: given once; reopen and press again: no reset, the time actually left stays", async () => {
    const id = await order(10);
    await reopen(id, 1);
    await holdForCardPage([id], at(8)); // 2 left: 5 from now
    expect(await end(id)).toBe(13);
    expect(await cardPageExtraGiven([id], at(8))).toBe(true);
    await reopen(id, 9);
    expect(await end(id)).toBe(13); // reopening: nothing added
    await holdForCardPage([id], at(12)); // pressed again with 1 minute left: nothing more
    expect(await end(id)).toBe(13);
    expect((await logs(id, "order.hold_card_page")).length).toBe(1);
    // the page then shows the time actually left and leaves out "Once you start paying..."
    expect(LINK_TEXT.cardNote(3, 5, false)).toBe("This link holds your booking for 3 minutes.");
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("!(o.holdExpiresAt && minutesLeft(o.holdExpiresAt) < 2) && <p data-card-note"); // never "1 minutes"
    expect(LINK_TEXT.cardNote(4, 5, true)).toBe("This link holds your booking for 4 minutes. Once you start paying, you get 5 more minutes.");
  });

  it("add 3 minutes: at most two times per link; reopening after each add gives nothing back", async () => {
    const id = await order(10);
    await reopen(id, 0);
    expect((await addMinutesToHold([id], at(9))).ok).toBe(true);
    expect(await end(id)).toBe(13);
    await reopen(id, 10);
    expect(await addMinutesOffer([id], at(12))).toMatchObject({ show: true, usesLeft: 1 });
    expect((await addMinutesToHold([id], at(12))).ok).toBe(true);
    expect(await end(id)).toBe(16);
    await reopen(id, 13);
    expect(await addMinutesOffer([id], at(15.5))).toMatchObject({ show: false, usesLeft: 0 });
    expect((await addMinutesToHold([id], at(15.5))).ok).toBe(false);
    expect(await end(id)).toBe(16);
  });

  it("the decline +5: once per link (a second decline, another reference, adds nothing); the add-3 count is not given back", async () => {
    const id = await order(10);
    await reopen(id, 0);
    await holdForCardPage([id], at(6)); // 4 left: 5 from now
    expect(await end(id)).toBe(11);
    await holdAfterDecline([id], "q17-a", at(7));
    expect(await end(id)).toBe(16);
    await reopen(id, 8);
    await holdAfterDecline([id], "q17-b", at(9)); // another decline: nothing more
    expect(await end(id)).toBe(16);
    expect((await logs(id, "order.hold_add_reset")).length).toBe(1);
    expect((await addMinutesToHold([id], at(15))).ok).toBe(true);
    expect((await addMinutesToHold([id], at(18.5))).ok).toBe(true);
    expect(await addMinutesOffer([id], at(21.5))).toMatchObject({ show: false, usesLeft: 0 }); // still two at most
  });

  it("a new link sent (the open time cleared) starts its own extras", async () => {
    const id = await order(10);
    await reopen(id, 0);
    await holdAfterDecline([id], "q17-c", at(1));
    expect(await end(id)).toBe(15);
    await db.update(schema.orders).set({ linkOpenedAt: null, holdExpiresAt: at(30) }).where(eq(schema.orders.id, id)); // sent again
    await reopen(id, 20);
    await holdAfterDecline([id], "q17-d", at(21));
    expect(await end(id)).toBe(35);
  });

  it("the second (last) add shows the warning slot with Abraham's words; the first does not", async () => {
    clearWordsCache();
    await loadWords();
    expect(addTimeLastWarning(2, 3)).toBeNull();
    expect(addTimeLastWarning(1, 3)).toBe("This is the last time to add 3 minutes.");
    const btn = readFileSync("src/app/pay/[orderId]/AddTimeButton.tsx", "utf8");
    expect(btn).toContain("{left === 1 && lastWarning && <p data-add-time-last");
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("lastWarning: addTimeLastWarning(1, t.add)");
  });

  it("the warning is editable on Settings > Wording ({minutes} kept)", async () => {
    await saveSetting(WORD_KEY("paylink.addTimeLastWarning") as never, "Last chance: {minutes} more minutes." as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(addTimeLastWarning(1, 3)).toBe("Last chance: 3 more minutes.");
    const { checkWords } = await import("@/lib/customer-words");
    expect(checkWords("paylink.addTimeLastWarning", "Last time.")).toMatch(/\{minutes\}/);
  });

  it("base holds stay 10 minutes (phone) and 25 (Admin)", async () => {
    expect([await linkHoldMinutes("phone"), await linkHoldMinutes("admin")]).toEqual([10, 25]);
  });
});
