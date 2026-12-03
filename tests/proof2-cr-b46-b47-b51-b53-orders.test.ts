import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof (Dec 3, 2026), Complete Rental p7-8:
 *  CR-B46 rental lifecycle with permitted moves (rentalLifecycleOn);
 *  CR-B53 mark lost or declined, reopen, with a reason (orderLostReopenOn);
 *  CR-B47 / D-1 quote holds, both documents' versions behind quoteHoldMode (never = today);
 *  CR-B51 free pull sheet extras (pullSheetItemsOn) and optional quote lines (optionalQuoteLinesOn).
 * Every switch Off by default = today. Test data only, in memory; nothing is charged or sent.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }) }));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { choiceInfo } from "@/lib/choice-info";
import { checkBookable } from "@/lib/services/availability";
import { createOrderWithItems, lifecycleOf, orderStep, markOrderLost, reopenOrder, holdForQuote, activeQuoteHold } from "@/lib/services/orders";
import { LIFECYCLE, LIFECYCLE_LABEL, LIFECYCLE_MOVES, HOLDS_STOCK, isLifecycleMove, leadStep, quoteStep } from "@/lib/rental-lifecycle";
import { titleCase } from "@/lib/title-case";
import { parsePullSheetItems, pullSheetPackLines, setPullSheetItems } from "@/lib/pull-sheet-extras";
import { packingTotals } from "@/lib/packing-list";
import { setOptionalLines, optionalLinesOf, acceptOptionalLine } from "@/lib/quote-optional-lines";

let item = 0;
let other = 0;
const set = async (k: string, v: unknown) => {
  await saveSetting(k as never, v as never);
  clearSettingsCache();
};
const next = (d: string, n = 1) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const hours = (n: number) => new Date(Date.now() + n * 3_600_000);

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Lifecycle Castles", sortOrder: 1, active: true }).returning();
  item = (await db.insert(schema.products).values({ categoryId: c.id, name: "Lifecycle Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  other = (await db.insert(schema.products).values({ categoryId: c.id, name: "Lifecycle Slide", priceCents: 9000, quantity: 5, active: true }).returning())[0].id;
});

describe("CR-B46: the rental lifecycle (rentalLifecycleOn, Off = today)", () => {
  it("the switches are Off by default and in All Settings", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["rentalLifecycleOn", "orderLostReopenOn", "pullSheetItemsOn", "optionalQuoteLinesOn"]) {
      expect(d[k], k).toBe(false);
      expect(configDef(k)?.type, k).toBe("bool");
    }
    expect(d.quoteHoldMode).toBe("never");
    expect(configDef("quoteHoldMode")?.choices).toEqual(["never", "staff_explicit", "owner_only"]);
    for (const c of ["never", "staff_explicit", "owner_only"]) expect(choiceInfo("quoteHoldMode", c).note.length).toBeGreaterThan(5);
  });
  it("every step of the document's table, with Title Case words; holds stock only where the table says", () => {
    expect(LIFECYCLE).toHaveLength(15);
    for (const s of LIFECYCLE) expect(LIFECYCLE_LABEL[s]).toBe(titleCase(LIFECYCLE_LABEL[s]));
    expect(LIFECYCLE.filter((s) => HOLDS_STOCK[s])).toEqual(["held", "confirmed", "preparing", "out_for_delivery", "delivered", "pickup_scheduled", "returned_inspection"]);
    // permitted moves: a lead is never delivered directly; a lost quote comes back only as a hold
    expect(isLifecycleMove("lead", "delivered")).toBe(false);
    expect(isLifecycleMove("lost", "held")).toBe(true);
    expect(isLifecycleMove("lost", "confirmed")).toBe(false);
    for (const [from, tos] of Object.entries(LIFECYCLE_MOVES)) for (const to of tos) expect(LIFECYCLE, `${from}>${to}`).toContain(to);
  });
  it("maps every record the system keeps to its step", () => {
    expect(leadStep("new")).toBe("lead");
    expect(leadStep("not_proceeding")).toBe("lost");
    expect(leadStep("converted")).toBe("order");
    expect(quoteStep({ bookInvoiceId: null }, "2027-01-01")).toBe("quote_draft");
    expect(quoteStep({ bookInvoiceId: 4 }, "2027-01-01")).toBe("quote_sent");
    expect(quoteStep({ bookInvoiceId: 4, validUntil: "2026-12-31" }, "2027-01-01")).toBe("expired");
    expect(orderStep({ status: "ON_HOLD" })).toBe("held");
    expect(orderStep({ status: "CONFIRMED", stages: ["accepted"] })).toBe("preparing");
    expect(orderStep({ status: "CONFIRMED", stages: ["out_for_delivery"] })).toBe("out_for_delivery");
    expect(orderStep({ status: "DELIVERED", stages: ["delivered", "out_for_pickup"] })).toBe("pickup_scheduled");
    expect(orderStep({ status: "PICKED_UP", awaitingInspection: true })).toBe("returned_inspection");
    expect(orderStep({ status: "PICKED_UP", balanceCents: 0 })).toBe("completed");
    expect(orderStep({ status: "CANCELLED", eventDetails: { closedAs: "lost" } })).toBe("lost");
    expect(orderStep({ status: "HOLD_EXPIRED" })).toBe("expired");
  });
  it("Off: nothing is worked out; On: a confirmed order's step", async () => {
    const r = await createOrderWithItems({ items: [{ productId: other, qty: 1 }], eventDate: "2027-08-02", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("not booked");
    expect(await lifecycleOf(r.orderId)).toBeNull();
    await set("rentalLifecycleOn", true);
    expect(await lifecycleOf(r.orderId)).toMatchObject({ step: "confirmed", label: "Confirmed", holdsStock: true });
    await set("rentalLifecycleOn", false);
  });
});

describe("CR-B53: mark lost or declined, and reopen, with a reason (orderLostReopenOn)", () => {
  it("Off: refused and nothing changes", async () => {
    const r = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: "2027-09-07", channel: "POS", status: "ON_HOLD", holdExpiresAt: hours(48) });
    if (!r.ok) throw new Error("not booked");
    expect((await markOrderLost(r.orderId, { reason: "Booked elsewhere" }, null)).ok).toBe(false);
    expect((await order(r.orderId)).status).toBe("ON_HOLD");
  });
  it("On: a reason is needed; marked lost frees the item, keeps the order and logs the reason; reopened as a hold re-checks stock", async () => {
    await set("orderLostReopenOn", true);
    const day = "2027-09-14";
    const r = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: day, channel: "POS", status: "ON_HOLD", holdExpiresAt: hours(48) });
    if (!r.ok) throw new Error("not booked");
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(0);
    expect((await markOrderLost(r.orderId, { reason: " " }, null)).ok).toBe(false);
    const lost = await markOrderLost(r.orderId, { as: "lost", reason: "Booked with another company" }, null);
    expect(lost.ok).toBe(true);
    const o = await order(r.orderId);
    expect(o.status).toBe("CANCELLED");
    expect((o.eventDetails as Record<string, string>).closedAs).toBe("lost");
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(1);
    expect(orderStep({ status: o.status, eventDetails: o.eventDetails })).toBe("lost");
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.marked_lost"));
    expect(JSON.stringify(log.at(-1)?.after)).toContain("Booked with another company");
    // someone else books the only unit: reopening is refused and nothing changes
    const taker = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: day, channel: "PHONE", status: "CONFIRMED" });
    expect(taker.ok).toBe(true);
    const refused = await reopenOrder(r.orderId, { reason: "Customer called back", end: hours(24) }, null);
    expect(refused.ok).toBe(false);
    expect((await order(r.orderId)).status).toBe("CANCELLED");
  });
  it("On: declined, then reopened as a staff hold when the item is free; money on an order is never marked lost", async () => {
    const day = "2027-09-21";
    const r = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hours(1) });
    if (!r.ok) throw new Error("not booked");
    expect((await markOrderLost(r.orderId, { as: "declined", reason: "Customer said no" }, null)).ok).toBe(true);
    expect(orderStep({ status: "CANCELLED", eventDetails: (await order(r.orderId)).eventDetails })).toBe("declined");
    const back = await reopenOrder(r.orderId, { reason: "Customer changed their mind", end: hours(24) }, null);
    expect(back.ok).toBe(true);
    const o = await order(r.orderId);
    expect(o.status).toBe("ON_HOLD");
    expect((o.eventDetails as Record<string, string>).closedAs).toBeUndefined();
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(0);
    await db.update(schema.orders).set({ paidCents: 5000 }).where(eq(schema.orders.id, r.orderId));
    expect((await markOrderLost(r.orderId, { reason: "x" }, null)).message).toMatch(/Money was paid/);
    const booked = await createOrderWithItems({ items: [{ productId: other, qty: 1 }], eventDate: day, channel: "POS", status: "CONFIRMED" });
    if (!booked.ok) throw new Error("not booked");
    expect((await markOrderLost(booked.orderId, { reason: "x" }, null)).ok).toBe(false);
    await set("orderLostReopenOn", false);
  });
});

describe("CR-B47 / D-1: quote holds, every option behind quoteHoldMode (never = today)", () => {
  let quoteId = 0;
  const day = "2027-10-05";
  beforeAll(async () => {
    const [v] = await db.insert(schema.posQuoteVersions).values({ quoteId: null, version: 1, eventDate: day, customerName: "Quote Hold Family", customerPhone: "+18455550921", form: { date: day, items: { [item]: 1 }, name: "Quote Hold Family" }, totalCents: 20000 }).returning();
    quoteId = v.id;
    await db.update(schema.posQuoteVersions).set({ quoteId }).where(eq(schema.posQuoteVersions.id, v.id));
  });
  it("never (today): refused; the quote holds no stock", async () => {
    const r = await holdForQuote(quoteId, hours(24), { userId: null, role: "owner" });
    expect(r.ok).toBe(false);
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(1);
  });
  it("owner_only (Complete Rental): staff are refused, the Owner holds it until the end time", async () => {
    await set("quoteHoldMode", "owner_only");
    expect((await holdForQuote(quoteId, hours(24), { userId: null, role: "secretary" })).ok).toBe(false);
    const r = await holdForQuote(quoteId, hours(24), { userId: null, role: "owner" });
    expect(r.ok).toBe(true);
    expect(await activeQuoteHold(quoteId)).toBe(r.orderId);
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(0);
    // one active hold per quote
    expect((await holdForQuote(quoteId, hours(24), { userId: null, role: "owner" })).ok).toBe(false);
    // at its end time it stops counting (the staff hold job then marks it Hold Expired)
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.orders.id, r.orderId!));
    expect(await checkBookable(item, 1, day, db, next(day))).toBe(1);
    expect(await activeQuoteHold(quoteId)).toBeNull();
  });
  it("staff_explicit (Website-First): staff hold one quote; a quote for a taken unit holds nothing", async () => {
    await set("quoteHoldMode", "staff_explicit");
    const r = await holdForQuote(quoteId, hours(2), { userId: null, role: "secretary" });
    expect(r.ok).toBe(true);
    const [v2] = await db.insert(schema.posQuoteVersions).values({ quoteId: null, version: 1, eventDate: day, customerName: "Second Family", customerPhone: "+18455550922", form: { date: day, items: { [item]: 1 }, name: "Second Family" }, totalCents: 20000 }).returning();
    await db.update(schema.posQuoteVersions).set({ quoteId: v2.id }).where(eq(schema.posQuoteVersions.id, v2.id));
    const before = (await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders))[0].n;
    expect((await holdForQuote(v2.id, hours(2), { userId: null, role: "owner" })).ok).toBe(false);
    expect((await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders))[0].n).toBe(before);
    await set("quoteHoldMode", "never");
  });
});

describe("CR-B51: free pull sheet extras (pullSheetItemsOn) and optional quote lines (optionalQuoteLinesOn)", () => {
  it("extras: the lines are checked; Off nothing is saved or shown; On they show on the packing list, marked not charged", async () => {
    expect(parsePullSheetItems("Extension cord x2\nTarp").items).toEqual([{ name: "Extension cord", qty: 2 }, { name: "Tarp", qty: 1 }]);
    expect(parsePullSheetItems("<b>").problem).not.toBeNull();
    const r = await createOrderWithItems({ items: [{ productId: other, qty: 1 }], eventDate: "2027-11-02", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("not booked");
    expect((await setPullSheetItems(r.orderId, "Extension cord x2", null)).ok).toBe(false);
    await set("pullSheetItemsOn", true);
    expect((await setPullSheetItems(r.orderId, "Extension cord x2\nTarp", null)).ok).toBe(true);
    const o = await order(r.orderId);
    const totalBefore = o.totalCents;
    const lines = pullSheetPackLines([{ o }], { pullSheetItemsOn: true });
    const packing = packingTotals([{ o, stop: "delivery" }], [{ orderId: o.id, qty: 1, name: "Lifecycle Slide" }, ...lines]);
    expect(packing.out.map((l) => `${l.name} ${l.qty}`)).toEqual(["Extension cord (not charged) 2", "Lifecycle Slide 1", "Tarp (not charged) 1"]);
    expect(pullSheetPackLines([{ o }], { pullSheetItemsOn: false })).toEqual([]);
    // never charged: the order's lines and total are unchanged
    expect((await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id))).length).toBe(1);
    expect((await order(r.orderId)).totalCents).toBe(totalBefore);
    await set("pullSheetItemsOn", false);
  });
  it("optional lines: Off refused; On saved as a new version outside the total; accepting one moves it in as the next version", async () => {
    await set("posQuotesOn", true);
    const day = "2027-11-09";
    const { saveQuoteVersion } = await import("@/lib/pos-quotes");
    const { quoteBooking } = await import("@/lib/services/pricing");
    const form = { date: day, items: { [String(other)]: 1 }, name: "Optional Family", phone: "845-555-0931", email: "", address: "12 Forest Road, Monroe", notes: "", thuSun: false, taxExempt: false, setup: false };
    const priced = await quoteBooking({ items: [{ productId: other, qty: 1 }], eventDate: day, thuSun: false, phone: null, address: form.address });
    const v1 = await saveQuoteVersion(form, priced, null, null);
    expect((await setOptionalLines(v1.quoteId, { [String(item)]: 1 }, null)).ok).toBe(false);
    await set("optionalQuoteLinesOn", true);
    const s2 = await setOptionalLines(v1.quoteId, { [String(item)]: 1 }, null);
    expect(s2).toMatchObject({ ok: true, version: 2 });
    const [ver2] = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.version, 2));
    expect(ver2.totalCents).toBe(v1.totalCents); // not in the total
    expect(await optionalLinesOf(v1.quoteId)).toEqual([{ productId: item, name: "Lifecycle Castle", qty: 1, unitCents: 20000, lineCents: 20000 }]);
    const acc = await acceptOptionalLine(v1.quoteId, item, null);
    expect(acc).toMatchObject({ ok: true, version: 3 });
    const vs = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.quoteId, v1.quoteId));
    const v3 = vs.find((v) => v.version === 3)!;
    expect(Object.keys((v3.form as { items: Record<string, number> }).items).sort()).toEqual([String(item), String(other)].sort());
    expect(v3.totalCents!).toBeGreaterThan(v1.totalCents!);
    expect(await optionalLinesOf(v1.quoteId)).toEqual([]);
    // version 1 is unchanged (versions are kept as they were)
    expect((vs.find((v) => v.version === 1)!.form as { items: Record<string, number> }).items).toEqual({ [String(other)]: 1 });
    await set("optionalQuoteLinesOn", false);
    await set("posQuotesOn", false);
  });
});

describe("CR-B51: recurring bookings (recurringOrdersOn, Off = today)", () => {
  it("the dates: every week, every month (a month without the day is skipped, never moved)", async () => {
    const { repeatDates } = await import("@/lib/services/orders");
    expect(repeatDates("2027-01-05", "week", 3)).toEqual(["2027-01-12", "2027-01-19", "2027-01-26"]);
    expect(repeatDates("2027-01-31", "month", 3)).toEqual(["2027-03-31"]);
    expect(repeatDates("2027-01-05", "week", 99)).toHaveLength(26);
  });
  it("Off: refused; On: each repeat is its own staff hold, checked like a booking; a taken date is listed and skipped", async () => {
    const { repeatOrder } = await import("@/lib/services/orders");
    expect((SETTING_DEFAULTS as Record<string, unknown>).recurringOrdersOn).toBe(false);
    const src = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: "2027-12-06", channel: "POS", status: "CONFIRMED", customer: { name: "Weekly Camp", phone: "+18455550944", address: "3 Camp Road, Monroe" } });
    if (!src.ok) throw new Error("not booked");
    expect((await repeatOrder(src.orderId, ["2027-12-13"], hours(48), null)).ok).toBe(false);
    await set("recurringOrdersOn", true);
    const taken = await createOrderWithItems({ items: [{ productId: item, qty: 1 }], eventDate: "2027-12-20", channel: "PHONE", status: "CONFIRMED" });
    expect(taken.ok).toBe(true);
    const r = await repeatOrder(src.orderId, ["2027-12-13", "2027-12-20", "2027-12-27"], hours(48), null);
    expect(r.ok).toBe(true);
    expect(r.made.map((m) => m.date)).toEqual(["2027-12-13", "2027-12-27"]);
    expect(r.taken).toEqual(["2027-12-20"]);
    for (const m of r.made) {
      const o = await order(m.orderId);
      expect([o.status, o.paidCents, o.deliveryAddress]).toEqual(["ON_HOLD", 0, (await order(src.orderId)).deliveryAddress]);
    }
    expect(await checkBookable(item, 1, "2027-12-13", db, next("2027-12-13"))).toBe(0);
    await set("recurringOrdersOn", false);
  });
});
