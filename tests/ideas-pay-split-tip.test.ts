import { describe, expect, it, vi } from "vitest";

/*
 * Abraham's ideas list (Dec 4, 2026), Payments #3 (pay with more than one card on the payment link, payLinkSplitOn) and
 * #8 (tip at checkout, payTipOn). Every switch Off = today. New customer words are drafts (empty approved copy = nothing
 * shown). Nothing here charges, refunds or voids a card.
 */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as X from "@/lib/pay-extras";

const SPLIT_ON = { payLinkSplitOn: true, payLinkSplitWords: "Amount for this card" };
const TIP_ON = { payTipOn: true, payTipHeading: "Add a tip for our delivery team", tipLineName: "Tip for the delivery team" };

let n = 0;
async function mkOrder(o: { subtotal?: number; total?: number; paid?: number; status?: string; driver?: number | null; pickup?: number | null } = {}) {
  n++;
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone: `+1845555${String(8000 + n)}`, email: `t${n}@example.com` }).returning();
  const [row] = await db
    .insert(schema.orders)
    .values({ status: o.status ?? "PENDING_PAYMENT", channel: "WEB", customerId: c.id, eventDate: "2027-01-17", pickupDate: "2027-01-17", subtotalCents: o.subtotal ?? 20000, totalCents: o.total ?? o.subtotal ?? 20000, paidCents: o.paid ?? 0, deliveryDriverId: o.driver ?? null, pickupDriverId: o.pickup ?? null, holdExpiresAt: new Date(Date.now() + 600_000) } as never)
    .returning();
  return row;
}
const services = (id: number) => db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id));

describe("switches: Off and empty by default (today)", () => {
  it("every new setting starts Off / draft", () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect([d.payLinkSplitOn, d.payTipOn, d.payTipCustomOn]).toEqual([false, false, false]);
    expect([d.payLinkSplitWords, d.payLinkSplitWordsDraft, d.payTipHeading, d.payTipHeadingDraft]).toEqual(["", "", "", ""]);
    expect([d.payLinkSplitMaxCards, d.payLinkSplitMinDollars]).toEqual(["2", "10"]);
    expect([d.payTipMode, d.payTipChoices, d.payTipBase, d.payTipMaxDollars, d.payTipGoesTo]).toEqual(["percent", "10,15,20", "rentals", "200", "deliveryStaff"]);
  });
  it("Off: no split box and no tip box, even with approved words", async () => {
    const o = await mkOrder();
    expect(X.splitWords({ payLinkSplitWords: "Amount for this card" })).toBe("");
    expect(await X.splitOffer({ payLinkSplitWords: "x" }, [o.id], 20000, true, 0)).toBeNull();
    expect(X.tipWords({ payTipHeading: "h", tipLineName: "t" })).toBeNull();
    expect(await X.tipOffer({ payTipHeading: "h", tipLineName: "t" }, o.id)).toBeNull();
    expect(await X.setCheckoutTip({ payTipHeading: "h", tipLineName: "t" }, o.id, 1000)).toBe(false);
    expect(await services(o.id)).toHaveLength(0);
  });
  it("On without approved words: nothing shown (words stay drafts)", async () => {
    const o = await mkOrder();
    expect(await X.splitOffer({ payLinkSplitOn: true, payLinkSplitWordsDraft: "draft" }, [o.id], 20000, true, 0)).toBeNull();
    expect(X.tipWords({ payTipOn: true, payTipHeadingDraft: "draft", tipLineName: "Tip" })).toBeNull();
    expect(X.tipWords({ payTipOn: true, payTipHeading: "Tip?", tipLineName: "" })).toBeNull();
  });
});

describe("#3 pay with more than one card", () => {
  it("the Owner's rules, with safe fallbacks", () => {
    expect(X.splitRule({})).toEqual({ maxCards: 2, minCents: 1000 });
    expect(X.splitRule({ payLinkSplitMaxCards: "4", payLinkSplitMinDollars: "25.50" })).toEqual({ maxCards: 4, minCents: 2550 });
    expect(X.splitRule({ payLinkSplitMaxCards: "9", payLinkSplitMinDollars: "abc" })).toEqual({ maxCards: 2, minCents: 1000 });
  });
  it("checks the amount for this card", () => {
    const s = { ...SPLIT_ON };
    expect(X.checkSplitAmount(s, 20000, 0, 0)).toBe("Please enter the amount for this card.");
    expect(X.checkSplitAmount(s, 20000, -1, 0)).toBe("Please enter the amount for this card.");
    expect(X.checkSplitAmount(s, 20000, 20001, 0)).toBe("Please enter no more than $200.00.");
    expect(X.checkSplitAmount(s, 20000, 20000, 0)).toBeNull(); // the whole amount: an ordinary payment
    expect(X.checkSplitAmount(s, 20000, 999, 0)).toBe("Please enter at least $10.00 for this card.");
    expect(X.checkSplitAmount(s, 20000, 19500, 0)).toBe("Please leave at least $10.00 for the next card, or pay the whole $200.00.");
    expect(X.checkSplitAmount(s, 20000, 12000, 0)).toBeNull();
    // two cards (the default): the second card pays the rest
    expect(X.checkSplitAmount(s, 8000, 4000, 1)).toBe("Please pay the rest, $80.00, with this card.");
    // up to four cards
    expect(X.checkSplitAmount({ ...s, payLinkSplitMaxCards: "4" }, 8000, 4000, 2)).toBeNull();
    expect(X.checkSplitAmount({ ...s, payLinkSplitMaxCards: "4" }, 8000, 4000, 3)).toBe("Please pay the rest, $80.00, with this card.");
  });
  it("the box: one-day orders whose link takes the whole amount, big enough to split; last card shows no box", async () => {
    const o = await mkOrder();
    expect(await X.splitOffer(SPLIT_ON, [o.id], 20000, true, 0)).toEqual({ label: "Amount for this card", minCents: 1000, dueCents: 20000, lastCard: false });
    expect(await X.splitOffer(SPLIT_ON, [o.id, o.id + 1], 20000, true, 0)).toBeNull(); // several days
    expect(await X.splitOffer(SPLIT_ON, [o.id], 20000, false, 0)).toBeNull(); // deposit or plan part
    expect(await X.splitOffer(SPLIT_ON, [o.id], 1999, true, 0)).toBeNull(); // too small
    await X.startSplitPart(o.id, 12000, 20000, 0);
    // a card page opened but not paid does not count as a part
    expect(await X.splitPartsSoFar(o.id, 0)).toBe(0);
    expect(await X.splitPartsSoFar(o.id, 12000)).toBe(1);
    expect((await X.splitOffer(SPLIT_ON, [o.id], 8000, true, 12000))?.lastCard).toBe(true);
    expect(await X.isCustomerSplitPart(o.id, 12000)).toBe(true);
    expect(await X.isCustomerSplitPart(o.id, 8000)).toBe(false);
  });
  it("the first card's payment keeps the order waiting for the rest, items booked, link still open for the next card", async () => {
    h.s = { ...SPLIT_ON };
    const { markPaid } = await import("@/lib/orders");
    const { linkExpired } = await import("@/lib/late-payment");
    const o = await mkOrder();
    await X.startSplitPart(o.id, 12000, 20000, 0);
    await markPaid(o.id, 12000, "sola", "sp1");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(12000);
    expect(after.status).toBe("PENDING_PAYMENT");
    expect(after.notes ?? "").toContain("the customer is paying with more than one card");
    expect(after.holdExpiresAt).toBeNull();
    // an hour later the link is still open for the second card
    expect(await linkExpired([{ order: after }], new Date(Date.now() + 3600_000))).toBe(false);
    expect(await X.splitOffer(SPLIT_ON, [o.id], 8000, true, 12000)).toMatchObject({ lastCard: true });
    h.s = {};
  });
  it("without a split part the same partial payment needs attention, as today", async () => {
    const { markPaid } = await import("@/lib/orders");
    const o = await mkOrder();
    await markPaid(o.id, 12000, "sola", "sp2");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.status).toBe("NEEDS_ATTENTION");
  });
});

describe("#8 tip at checkout", () => {
  it("the Owner's choices: percent of rentals or of the order, or dollars; up to five; the maximum", () => {
    const order = { subtotalCents: 20000, totalCents: 23000 };
    expect(X.tipChoices(TIP_ON, order)).toEqual([
      { label: "10%", cents: 2000 },
      { label: "15%", cents: 3000 },
      { label: "20%", cents: 4000 },
    ]);
    expect(X.tipChoices({ ...TIP_ON, payTipBase: "total" }, order).map((c) => c.cents)).toEqual([2300, 3450, 4600]);
    expect(X.tipChoices({ ...TIP_ON, payTipMode: "dollars", payTipChoices: "$5, 10, 20" }, order)).toEqual([
      { label: "$5.00", cents: 500 },
      { label: "$10.00", cents: 1000 },
      { label: "$20.00", cents: 2000 },
    ]);
    expect(X.tipChoices({ ...TIP_ON, payTipMode: "dollars", payTipChoices: "" }, order).map((c) => c.cents)).toEqual([1000, 2000, 3000]);
    expect(X.tipRule({ payTipChoices: "1,2,3,4,5,6,7" }).choices).toEqual([1, 2, 3, 4, 5]);
    expect(X.tipRule({ payTipChoices: "150" }).choices).toEqual([10, 15, 20]); // no percent over 100
    expect(X.tipChoices({ ...TIP_ON, payTipMaxDollars: "35" }, order).map((c) => c.cents)).toEqual([2000, 3000]);
    expect(X.tipRule({}).goesTo).toBe("deliveryStaff");
    expect(X.tipRule({ payTipGoesTo: "bothStaff" }).goesTo).toBe("bothStaff");
    expect(X.tipRule({ payTipGoesTo: "business" }).goesTo).toBe("business");
  });
  it("the customer's pick is checked on the server", () => {
    const order = { subtotalCents: 20000, totalCents: 20000 };
    expect(X.chosenTipCents(TIP_ON, order, null)).toBeNull();
    expect(X.chosenTipCents(TIP_ON, order, { index: 1 })).toEqual({ cents: 3000 });
    expect(X.chosenTipCents(TIP_ON, order, { index: 9 })).toBeNull();
    expect(X.chosenTipCents(TIP_ON, order, { cents: 1234 })).toBeNull(); // own amount Off
    const own = { ...TIP_ON, payTipCustomOn: true };
    expect(X.chosenTipCents(own, order, { cents: 1234 })).toEqual({ cents: 1234 });
    expect(X.chosenTipCents(own, order, { cents: -1 })).toEqual({ error: "Please enter the tip in dollars and cents." });
    expect(X.chosenTipCents(own, order, { cents: 20001 })).toEqual({ error: "Please enter a tip of no more than $200.00." });
    expect(X.chosenTipCents(own, order, { cents: 0 })).toBeNull();
  });
  it("adds the tip line (no tax); a customer who comes back before paying chooses again; staff's and paid lines are never touched", async () => {
    const o = await mkOrder();
    const offer = await X.tipOffer(TIP_ON, o.id);
    expect(offer).toMatchObject({ heading: "Add a tip for our delivery team", customOn: false, maxCents: 20000 });
    expect(await X.setCheckoutTip(TIP_ON, o.id, 3000)).toBe(true);
    let lines = await services(o.id);
    expect(lines.map((l) => [l.name, l.amountCents, l.taxable])).toEqual([["Tip for the delivery team", 3000, false]]);
    const [withTip] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(withTip.totalCents).toBe(23000);
    // a percent of the order total is worked out without the earlier tip
    const tot = { ...TIP_ON, payTipBase: "total" };
    expect((await X.tipOffer(tot, o.id))?.choices.map((c) => c.cents)).toEqual([2000, 3000, 4000]);
    // came back: still offered, changes, then no tip removes it
    expect(await X.tipOffer(TIP_ON, o.id)).not.toBeNull();
    expect(await X.setCheckoutTip(TIP_ON, o.id, 3000)).toBe(false);
    expect(await X.setCheckoutTip(TIP_ON, o.id, 2000)).toBe(true);
    expect((await services(o.id))[0].amountCents).toBe(2000);
    expect(await X.setCheckoutTip(TIP_ON, o.id, 0)).toBe(true);
    expect(await services(o.id)).toHaveLength(0);
    // paid line: locked, no box
    await X.setCheckoutTip(TIP_ON, o.id, 2000);
    await db.update(schema.orderServices).set({ lockedAt: new Date() }).where(eq(schema.orderServices.orderId, o.id));
    expect(await X.tipOffer(TIP_ON, o.id)).toBeNull();
    expect(await X.setCheckoutTip(TIP_ON, o.id, 0)).toBe(false);
    expect(await services(o.id)).toHaveLength(1);
    // staff's own tip line (Add Service): no box, never changed
    const o2 = await mkOrder();
    await db.insert(schema.orderServices).values({ orderId: o2.id, name: "Tip for the delivery team", amountCents: 1500, taxable: false });
    expect(await X.tipOffer(TIP_ON, o2.id)).toBeNull();
    expect(await X.setCheckoutTip(TIP_ON, o2.id, 3000)).toBe(false);
    lines = await services(o2.id);
    expect(lines[0].amountCents).toBe(1500);
  });
  it("the tips report: last choice per paid order, to the delivery staff, both staff or the business", async () => {
    const [d] = await db.insert(schema.adminUsers).values({ name: "Moshe", phone: "+18455559001", role: "staff" } as never).returning();
    const [p] = await db.insert(schema.adminUsers).values({ name: "Yossi", phone: "+18455559002", role: "staff" } as never).returning();
    const paid = await mkOrder({ driver: d.id, pickup: p.id });
    await X.setCheckoutTip(TIP_ON, paid.id, 1000);
    await X.setCheckoutTip(TIP_ON, paid.id, 3001);
    await db.update(schema.orders).set({ paidCents: 23001 }).where(eq(schema.orders.id, paid.id));
    const unpaid = await mkOrder({ driver: d.id });
    await X.setCheckoutTip(TIP_ON, unpaid.id, 500);
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const mine = (r: Awaited<ReturnType<typeof X.checkoutTips>>) => r.filter((t) => t.orderId === paid.id || t.orderId === unpaid.id);
    expect(mine(await X.checkoutTips({}, day)).map((t) => [t.orderId, t.cents, t.staff])).toEqual([[paid.id, 3001, [{ id: d.id, name: "Moshe", cents: 3001 }]]]);
    expect(mine(await X.checkoutTips({ payTipGoesTo: "bothStaff" }, day))[0].staff).toEqual([
      { id: d.id, name: "Moshe", cents: 1501 },
      { id: p.id, name: "Yossi", cents: 1500 },
    ]);
    expect(mine(await X.checkoutTips({ payTipGoesTo: "business" }, day))[0].staff).toEqual([]);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.checkout_tip"), eq(schema.auditLog.entityId, String(paid.id))));
    expect(log).toHaveLength(2);
  });
});

describe("the payment link page and action", () => {
  it("PayForm shows the boxes only when given (Off = no boxes, as today); no tip is preselected", async () => {
    const PayForm = (await import("@/app/pay/[orderId]/PayForm")).default;
    const base = { orderId: 1, token: "t", consent: { transactionalText: "a", marketingText: "b", smsNumber: "c" } };
    const plain = renderToStaticMarkup(createElement(PayForm, base));
    expect(plain).not.toContain("data-pay-tip");
    expect(plain).not.toContain("data-pay-split");
    const html = renderToStaticMarkup(
      createElement(PayForm, { ...base, tip: { heading: "Add a tip", choices: [{ label: "10%", cents: 2000 }], customOn: true, maxCents: 20000 }, split: { label: "Amount for this card", minCents: 1000, dueCents: 20000, lastCard: false } }),
    );
    expect(html).toContain("data-pay-tip");
    expect(html).toContain("Add a tip");
    expect(html).toContain("10% ($20.00)");
    expect(html).toContain("data-pay-split");
    expect(html).toContain("Amount for this card");
    expect((html.match(/name="tip" checked=""/g) ?? []).length).toBe(1); // the $0.00 choice
    const last = renderToStaticMarkup(createElement(PayForm, { ...base, split: { label: "x", minCents: 1000, dueCents: 8000, lastCard: true } }));
    expect(last).not.toContain("data-pay-split");
  });
  it("the page amount is never trusted: the action works out the tip and the split on the server", () => {
    const a = readFileSync("src/app/pay/[orderId]/actions.ts", "utf8");
    expect(a).toContain("X.chosenTipCents(linkSt, await X.tipBase(linkSt, group.primary.order)");
    expect(a).toContain("X.checkSplitAmount(linkSt, due, extras.splitCents");
    expect(a).toContain("await X.splitOffer(linkSt");
    const p = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(p).toContain("tip={tipBox} split={splitBox}");
  });
  it("toCents reads dollars and cents only", async () => {
    const { toCents } = await import("@/app/pay/[orderId]/PayForm");
    expect([toCents("12"), toCents("$12.5"), toCents(" 12.34 "), toCents("1.234"), toCents("abc"), toCents("-3")]).toEqual([1200, 1250, 1234, null, null, null]);
  });
});
