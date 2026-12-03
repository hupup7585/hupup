import { describe, expect, it, vi } from "vitest";

/*
 * Card order statuses (Abraham, Wed Dec 2, 2026, 3:01 PM ET), his exact words:
 *  "'Card Approved' means Paid, but not confirmed in sola (order hold)."
 *  "'Card Declined' means Paid but declined (by admin order hold, on a link added 10 minutes)."
 *  "'Order Confirmed' means Paid, approved, shows in sola."
 * Built the safe way: Card Approved counts nothing as paid until Sola's records show the sale; a decline records no
 * payment. Sola is simulated; every path runs through the real code.
 */
const h = vi.hoisted(() => ({ sms: [] as string[], emails: [] as string[], alerts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (_to: string, text: string) => (h.sms.push(text), { sent: true }),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
  sendMessage: async () => ({ sent: true }),
}));
vi.mock("@/lib/ops-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/ops-alerts")>()), alertOwner: async (subject: string) => void h.alerts.push(subject) }));

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber, releaseExpired } from "@/lib/orders";
import { processSolaNotice } from "@/lib/sola-notice";
import { cardApprovedInfo, cardStatusOf, markCardApproved } from "@/lib/card-status";
import { confirmFromSola } from "@/lib/sola-confirm";
import { payTimer } from "@/lib/late-payment";
import { saveSetting } from "@/lib/settings";
import { pendingOrder } from "./helpers/payment-check2-common";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const logs = async (id: number, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, action)));
const books = async (id: number) => db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
let day = 1;
const nextDate = () => `2027-02-${String(day++).padStart(2, "0")}`;
const approvedNotice = (id: number, ref: string, amount = "150.00") => processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xAuthAmount: amount, xRefNum: ref, xMaskedCardNumber: "4xxxxxxxxxxx1111" });

describe("card statuses: the names", () => {
  it("Card Approved, Card Declined and Order Confirmed, only where they apply", () => {
    expect(cardStatusOf({ status: "PENDING_PAYMENT", paymentResult: "card_approved", paidCents: 0 })).toBe("CARD_APPROVED");
    expect(cardStatusOf({ status: "ON_HOLD", paymentResult: "card_approved", paidCents: 0 })).toBe("CARD_APPROVED");
    expect(cardStatusOf({ status: "PENDING_PAYMENT", paymentResult: "declined", paidCents: 0 })).toBe("CARD_DECLINED");
    expect(cardStatusOf({ status: "ON_HOLD", paymentResult: "declined", paidCents: 0 })).toBe("CARD_DECLINED");
    expect(cardStatusOf({ status: "CONFIRMED", paymentResult: "approved", paidCents: 15000, solaRefNum: "123" })).toBe("ORDER_CONFIRMED");
    // as before: a paid order without a Sola sale (cash, Stripe), a declined try on a paid order, nothing recorded
    expect(cardStatusOf({ status: "CONFIRMED", paymentResult: "approved", paidCents: 15000, solaRefNum: null })).toBeNull();
    expect(cardStatusOf({ status: "PENDING_PAYMENT", paymentResult: "declined", paidCents: 500 })).toBeNull();
    expect(cardStatusOf({ status: "CONFIRMED", paymentResult: null, paidCents: 15000 })).toBeNull();
    expect(cardStatusOf({ status: "CANCELLED", paymentResult: "declined", paidCents: 0 })).toBeNull();
  });

  it("the names are Abraham's exact words and editable in Settings > Wording", async () => {
    const { WORD_DEFS } = await import("@/lib/customer-words");
    const text = (id: string) => WORD_DEFS.find((w) => w.id === id)?.text;
    expect(text("status.CARD_APPROVED")).toBe("Card Approved");
    expect(text("status.CARD_DECLINED")).toBe("Card Declined");
    expect(text("status.ORDER_CONFIRMED")).toBe("Order Confirmed");
  });

  it("shown on the orders list, the order page, the Dashboard and Bookkeeping", () => {
    expect(readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8")).toContain("paymentResult={o.payment_result} solaRefNum={o.sola_ref_num}");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("paymentResult={o.paymentResult} solaRefNum={o.solaRefNum}");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("data-card-approved");
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("paymentResult={o.payment_result}");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toContain("<CardStatuses from={from} to={to} />");
    expect(readFileSync("src/components/StatusBadge.tsx", "utf8")).toContain("word(`status.${card}`)");
  });
});

describe("card statuses: Card Approved, then Order Confirmed", () => {
  it("Sola returned approved: held, nothing paid, nothing booked; Sola's notice then confirms it with the usual text", async () => {
    const id = await pendingOrder(nextDate(), "CA-1");
    const before = await get(id);
    h.sms.length = 0;
    expect(await markCardApproved(id, { ref: "900001", cents: 15000, source: "test" })).toEqual([id]);
    let o = await get(id);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(o.paidCents).toBe(0);
    expect(o.paymentResult).toBe("card_approved");
    expect(cardStatusOf(o)).toBe("CARD_APPROVED");
    expect(await books(id)).toHaveLength(0);
    expect(h.sms).toHaveLength(0); // no confirmation yet
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Math.max(before.holdExpiresAt!.getTime(), Date.now() + 59 * 60_000)); // kept 60 minutes
    expect(await cardApprovedInfo(id)).toMatchObject({ cents: 15000, ref: "900001" });
    // the same return again changes nothing
    expect(await markCardApproved(id, { ref: "900001", cents: 15000, source: "test" })).toEqual([]);
    expect(await logs(id, "payment.card_approved")).toHaveLength(1);

    // Sola's signed notice (found in Sola's records): Paid, Confirmed, the confirmation text as today
    const r = await approvedNotice(id, "900001");
    expect(r.status).toBe(200);
    o = await get(id);
    expect(o.status).toBe("CONFIRMED");
    expect(o.paidCents).toBe(15000);
    expect(o.paymentResult).toBe("approved");
    expect(cardStatusOf(o)).toBe("ORDER_CONFIRMED");
    expect(await books(id)).toHaveLength(1);
    expect(o.paidNoticeRef).toBe("900001"); // the confirmation text and email went out as today (claimed once)
    // once confirmed, a late return with the same reference never marks it again
    expect(await markCardApproved(id, { ref: "900001", cents: 15000, source: "test" })).toEqual([]);
  });

  it("confirmed by Sola's report lookup too (the 5-minute watch and the order checks)", async () => {
    const id = await pendingOrder(nextDate(), "CA-2");
    await markCardApproved(id, { ref: "900002", cents: 15000, source: "test" });
    const txns = [{ refNum: "900002", invoice: `HU-${orderNumber(id)}`, amountCents: 15000, approved: true, command: "cc:sale", at: new Date(), last4: "1111", cardType: "Visa", phone: null, status: "Approved" }];
    const r = await confirmFromSola(id, { source: "test", txns: txns as never });
    expect(r.result).toBe("recorded");
    const o = await get(id);
    expect([o.status, o.paidCents, cardStatusOf(o)]).toEqual(["CONFIRMED", 15000, "ORDER_CONFIRMED"]);
  });

  it("not found in Sola's records when the hold ends: never released, Needs staff attention, the Owner emailed", async () => {
    const id = await pendingOrder(nextDate(), "CA-3");
    await markCardApproved(id, { ref: "900003", cents: 15000, source: "test" });
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    h.alerts.length = 0;
    const key = process.env.SOLA_API_KEY;
    delete process.env.SOLA_API_KEY;
    try {
      await releaseExpired();
    } finally {
      if (key !== undefined) process.env.SOLA_API_KEY = key;
    }
    const o = await get(id);
    expect(o.status).toBe("NEEDS_ATTENTION");
    expect(o.paidCents).toBe(0);
    expect(h.alerts).toContain("a card approval was not found in Sola");
  });

  it("a forged or odd reference is ignored; an order paid in full is never marked", async () => {
    const id = await pendingOrder(nextDate(), "CA-4");
    expect(await markCardApproved(id, { ref: "abc<script>", cents: 15000, source: "test" })).toEqual([]);
    expect(await markCardApproved(id, { ref: "", cents: 15000, source: "test" })).toEqual([]);
    await db.update(schema.orders).set({ paidCents: 15000, status: "CONFIRMED" }).where(eq(schema.orders.id, id));
    expect(await markCardApproved(id, { ref: "900004", cents: 15000, source: "test" })).toEqual([]);
  });

  it("the /paid return marks it only on a signed return with Sola's approved result; the customer's page is unchanged", () => {
    const src = readFileSync("src/app/paid/page.tsx", "utf8");
    expect(src).toContain('if (signed && orderId && group && !group.paid && sp.xResult === "A" && ref)');
    expect(src).toContain("markCardApproved(");
  });
});

describe("card statuses: Card Declined", () => {
  it("a payment link: no payment, status Card Declined, 10 more minutes on the hold", async () => {
    expect((await payTimer()).decline).toBe(10);
    const id = await pendingOrder(nextDate(), "CD-1");
    const before = (await get(id)).holdExpiresAt!.getTime();
    const r = await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "800001", xMaskedCardNumber: "4xxxxxxxxxxx2222" });
    expect(r.status).toBe(200);
    const o = await get(id);
    expect(o.paidCents).toBe(0);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(cardStatusOf(o)).toBe("CARD_DECLINED");
    expect(await books(id)).toHaveLength(0);
    expect(Math.round((o.holdExpiresAt!.getTime() - before) / 60_000)).toBe(10);
  });

  it("an Admin New booking order On hold: Card Declined, stays On hold, its hold unchanged", async () => {
    const id = await pendingOrder(nextDate(), "CD-2");
    const until = new Date(Date.now() + 30 * 60_000);
    await db.update(schema.orders).set({ status: "ON_HOLD", holdExpiresAt: until }).where(eq(schema.orders.id, id));
    await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "800002" });
    const o = await get(id);
    expect([o.status, o.paidCents, cardStatusOf(o)]).toEqual(["ON_HOLD", 0, "CARD_DECLINED"]);
    expect(o.holdExpiresAt!.getTime()).toBe(until.getTime());
  });

  it("a decline from another try never overwrites a Card Approved still being checked", async () => {
    const id = await pendingOrder(nextDate(), "CD-3");
    await markCardApproved(id, { ref: "900005", cents: 15000, source: "test" });
    await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "800003" });
    expect(cardStatusOf(await get(id))).toBe("CARD_APPROVED");
  });

  it("the Owner can change the minutes and the Card Approved wait in Admin (as before, with Undo)", async () => {
    await saveSetting("payDeclineMinutes" as never, "7" as never);
    expect((await payTimer()).decline).toBe(7);
    await saveSetting("payDeclineMinutes" as never, "10" as never);
    const reg = readFileSync("src/lib/config-registry.ts", "utf8");
    expect(reg).toContain("cardApprovedKeepMinutes: { mode: \"edit\"");
    const { keepMinutesOf } = await import("@/lib/card-status");
    expect(keepMinutesOf({})).toBe(60);
    expect(keepMinutesOf({ cardApprovedKeepMinutes: "30" })).toBe(30);
    expect(keepMinutesOf({ cardApprovedKeepMinutes: "0" })).toBe(60);
    expect(keepMinutesOf({ cardApprovedKeepMinutes: "999" })).toBe(60);
  });
});

describe("card statuses: Bookkeeping", () => {
  it("lists each card order of the dates (New York days) with its status name", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: CardStatuses } = await import("@/app/admin/(app)/bookkeeping/CardStatuses");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const html = renderToStaticMarkup(await CardStatuses({ from: today, to: today }));
    expect(html).toContain('data-card-status="ORDER_CONFIRMED"');
    expect(html).toContain('data-card-status="CARD_DECLINED"');
    expect(html).toContain(">Order Confirmed<");
    const none = renderToStaticMarkup(await CardStatuses({ from: "2020-01-01", to: "2020-01-02" }));
    expect(none).toContain("No card orders in this range.");
  });
});

describe("card statuses: a staff hold (Admin New booking) marked Card Approved", () => {
  it("its hold ending never just ends it: still not in Sola, it goes to Needs staff attention", async () => {
    const { expireStaffHolds } = await import("@/lib/staff-hold");
    const id = await pendingOrder(nextDate(), "CA-SH");
    await db.update(schema.orders).set({ status: "ON_HOLD" }).where(eq(schema.orders.id, id));
    await markCardApproved(id, { ref: "900077", cents: 15000, source: "test" });
    expect(cardStatusOf(await get(id))).toBe("CARD_APPROVED");
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    const key = process.env.SOLA_API_KEY;
    delete process.env.SOLA_API_KEY;
    try {
      await expireStaffHolds();
    } finally {
      if (key !== undefined) process.env.SOLA_API_KEY = key;
    }
    const o = await get(id);
    expect([o.status, o.paidCents]).toEqual(["NEEDS_ATTENTION", 0]);
  });

  it("a plain staff hold (no card approval) still ends as Hold expired, as before", async () => {
    const { expireStaffHolds } = await import("@/lib/staff-hold");
    const id = await pendingOrder(nextDate(), "SH-plain");
    await db.update(schema.orders).set({ status: "ON_HOLD", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    await expireStaffHolds();
    expect((await get(id)).status).toBe("HOLD_EXPIRED");
  });
});

describe("card statuses: the payment line in Admin", () => {
  it("Card Approved says it is waiting for Sola, never Not paid", async () => {
    const { payState } = await import("@/lib/pay-label");
    expect(payState({ totalCents: 15000, subtotalCents: 15000, paidCents: 0, paymentResult: "card_approved" }).state).toBe("Card approved · waiting for Sola");
    expect(payState({ totalCents: 15000, subtotalCents: 15000, paidCents: 0, paymentResult: "declined" }).state).toBe("Not paid · card declined");
    expect(payState({ totalCents: 15000, subtotalCents: 15000, paidCents: 15000, paymentResult: "approved" }).state).toBe("Paid in full");
  });
});

describe("card statuses: the orders list filter", () => {
  it("Card Approved, Card Declined and Order Confirmed can be chosen; each finds only its orders", async () => {
    const { listOrders } = await import("@/lib/admin-queries");
    const a = await pendingOrder(nextDate(), "F-A");
    await markCardApproved(a, { ref: "900090", cents: 15000, source: "test" });
    const d = await pendingOrder(nextDate(), "F-D");
    await processSolaNotice({ xResult: "D", xStatus: "Declined", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(d)}`, xRefNum: "800090" });
    const c = await pendingOrder(nextDate(), "F-C");
    await approvedNotice(c, "900091");
    const ids = async (status: string) => (await listOrders({ status, limit: 500 })).map((o) => o.id);
    expect(await ids("CARD_APPROVED")).toContain(a);
    expect(await ids("CARD_APPROVED")).not.toContain(d);
    expect(await ids("CARD_DECLINED")).toContain(d);
    expect(await ids("CARD_DECLINED")).not.toContain(c);
    expect(await ids("ORDER_CONFIRMED")).toContain(c);
    expect(await ids("ORDER_CONFIRMED")).not.toContain(a);
    for (const s of ["CARD_APPROVED", "CARD_DECLINED", "ORDER_CONFIRMED"]) for (const r of await listOrders({ status: s, limit: 500 })) expect(cardStatusOf({ status: r.status, paymentResult: r.payment_result, paidCents: r.paid_cents, solaRefNum: r.sola_ref_num })).toBe(s);
    expect(readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8")).toContain("data-card-filter={s}");
  });
});

describe("card statuses: open question 1, 'Card Approved means Paid' (Admin setting, Off by default)", () => {
  it("Off (as built): waiting for Sola; On: the payment line says Paid (Card Approved); money never counted either way", async () => {
    const { payState } = await import("@/lib/pay-label");
    const { getSettings } = await import("@/lib/settings");
    expect(((await getSettings()) as { cardApprovedShowPaid?: unknown }).cardApprovedShowPaid).toBe(false);
    const o = { totalCents: 15000, subtotalCents: 15000, paidCents: 0, paymentResult: "card_approved" };
    expect(payState(o).state).toBe("Card approved · waiting for Sola");
    expect(payState(o, { cardApprovedShowPaid: false }).state).toBe("Card approved · waiting for Sola");
    const on = payState(o, { cardApprovedShowPaid: true });
    expect(on.state).toBe("Paid (Card Approved)");
    expect([on.paid, on.due]).toEqual([0, 15000]); // still nothing counted
    // only a Card Approved order changes
    expect(payState({ ...o, paymentResult: "declined" }, { cardApprovedShowPaid: true }).state).toBe("Not paid · card declined");
    expect(payState({ ...o, paymentResult: null }, { cardApprovedShowPaid: true }).state).toBe("Not paid");
    expect(readFileSync("src/lib/config-registry.ts", "utf8")).toContain('cardApprovedShowPaid: { mode: "edit"');
    for (const f of ["src/app/admin/(app)/orders/page.tsx", "src/app/admin/(app)/page.tsx"]) expect(readFileSync(f, "utf8")).toContain("o.payment_result }, cap).state");
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("payState(o, (await import(\"@/lib/pay-label\")).payStateOpts(");
  });
});

describe("card statuses: Bookkeeping keeps delivered card sales", () => {
  it("a confirmed card order later Delivered or Picked up still lists as Order Confirmed; cancelled ones do not", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: CardStatuses } = await import("@/app/admin/(app)/bookkeeping/CardStatuses");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const del = await pendingOrder(nextDate(), "BK-D");
    await approvedNotice(del, "900201");
    await db.update(schema.orders).set({ status: "DELIVERED" }).where(eq(schema.orders.id, del));
    const can = await pendingOrder(nextDate(), "BK-C");
    await approvedNotice(can, "900202");
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, can));
    const html = renderToStaticMarkup(await CardStatuses({ from: today, to: today }));
    expect(html).toContain(`Order Number ${orderNumber(del)}`);
    expect(html).not.toContain(`Order Number ${orderNumber(can)}`);
  });
});

describe("PA-13: payment line options (staff screens)", () => {
  it("defaults as today; Owner-only Paid (Card Approved); the $0.00 declined line", async () => {
    const { payState, payStateOpts } = await import("@/lib/pay-label");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.cardApprovedShowPaid, d.cardApprovedShowPaidWho, d.declinedLineStyle]).toEqual([false, "everyone", "today"]);
    const approved = { totalCents: 20000, subtotalCents: 20000, paidCents: 0, paymentResult: "card_approved" };
    const declined = { ...approved, paymentResult: "declined" };
    expect(payState(approved, payStateOpts(d, "secretary")).state).toBe("Card approved · waiting for Sola");
    expect(payState(declined, payStateOpts(d, "owner")).state).toBe("Not paid · card declined");
    const on = { ...d, cardApprovedShowPaid: true };
    expect(payState(approved, payStateOpts(on, "secretary")).state).toBe("Paid (Card Approved)");
    const ownerOnly = { ...on, cardApprovedShowPaidWho: "owner" };
    expect(payState(approved, payStateOpts(ownerOnly, "secretary")).state).toBe("Card approved · waiting for Sola");
    expect(payState(approved, payStateOpts(ownerOnly, "owner")).state).toBe("Paid (Card Approved)");
    const zero = payState(declined, payStateOpts({ ...d, declinedLineStyle: "zero" }, "owner"));
    expect([zero.state, zero.declined]).toEqual(["Paid $0 · card declined", true]);
  });
});
