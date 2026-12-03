import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Website-First specification p5 and p7, Complete Rental System p10 (Dec 3, 2026): the Payment Exceptions List and its
   Dashboard numbers, from stored data only (Admin switch paymentExceptionsOn, Off by default). */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, fetches: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { groupExceptions, listPaymentExceptions, paymentDashboardNumbers, type ExceptionKind } from "@/lib/payment-exceptions";

const now = new Date();
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const order = async (v: Partial<typeof schema.orders.$inferInsert> = {}) =>
  (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-01", pickupDate: "2027-06-02", subtotalCents: 10000, totalCents: 10000, ...v }).returning())[0];
const book = (orderId: number, cents: number) => db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", amountCents: cents, orderId, source: "auto" });
/* Book entries are never deleted, so the rows add up through the file: each case looks only at its own orders and references. */
const mine = async (...ids: number[]) => (await listPaymentExceptions(now)).filter((r) => r.orderId !== null && ids.includes(r.orderId));

beforeEach(async () => {
  h.s = {};
  globalThis.fetch = (async () => {
    h.fetches++;
    throw new Error("no network in this test");
  }) as unknown as typeof fetch;
});

describe("the switch", () => {
  it("is Off by default and in Admin as Payment Exceptions List (Payments)", () => {
    expect(SETTING_DEFAULTS.paymentExceptionsOn).toBe(false);
    const d = configDefs().find((x) => x.key === "paymentExceptionsOn");
    expect(d?.label).toBe("Payment Exceptions List");
    expect(d?.group).toBe("Payments");
  });
  it("audit: the days to look back are editable in Admin (30 = as before, 1 to 365)", async () => {
    const { windowDays } = await import("@/lib/payment-exceptions");
    const { configDef, validateConfig } = await import("@/lib/config-registry");
    expect(SETTING_DEFAULTS.paymentExceptionsDays).toBe("30");
    expect(configDef("paymentExceptionsDays")).toMatchObject({ mode: "edit", group: "Payments" });
    expect(windowDays({})).toBe(30);
    expect(windowDays({ paymentExceptionsDays: "90" })).toBe(90);
    expect(windowDays({ paymentExceptionsDays: "0" })).toBe(30);
    expect(windowDays({ paymentExceptionsDays: "abc" })).toBe(30);
    expect(JSON.stringify(validateConfig(configDef("paymentExceptionsDays")!, "400"))).toMatch(/1 to 365/);
    expect(JSON.stringify(validateConfig(configDef("paymentExceptionsDays")!, "45"))).toContain("\"ok\":true");
  });
  it("Off: no list and no Dashboard numbers, even with exceptions stored", async () => {
    const o = await order({ paidCents: 15000 });
    await book(o.id, 15000);
    expect(await listPaymentExceptions(now)).toEqual([]);
    expect(await paymentDashboardNumbers(now)).toBeNull();
  });
  it("Off: the Dashboard and the page stay as today (card and page check the switch)", () => {
    const dash = readFileSync("src/app/admin/(app)/page.tsx", "utf8");
    expect(dash).toContain("<PaymentExceptionsCard />");
    const card = readFileSync("src/app/admin/(app)/PaymentExceptionsCard.tsx", "utf8");
    expect(card).toContain("if (!n) return null");
    const page = readFileSync("src/app/admin/(app)/payments/exceptions/page.tsx", "utf8");
    expect(page).toContain("requireOwner(\"/admin/payments/exceptions\")");
    expect(page).toContain("paymentExceptionsOn()");
    expect(page).not.toMatch(/<form|<button|action=/);
  });
});

describe("On: each kind from stored rows", () => {
  beforeEach(() => void (h.s = { paymentExceptionsOn: true }));

  it("a clean paid order gives nothing", async () => {
    const o = await order({ paidCents: 10000, solaRefNum: "R1" });
    await book(o.id, 10000);
    await db.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: 0, status: "sending", provider: "sola", createdAt: ago(2) });
    expect(await mine(o.id)).toEqual([]);
  });

  it("refunds: no answer, stuck sending, failed, failed later and not fully saved", async () => {
    const o = await order({ paidCents: 10000, refundedCents: 0 });
    await book(o.id, 10000);
    await db.insert(schema.orderRefunds).values([
      { orderId: o.id, amountCents: 1000, status: "unknown", provider: "stripe", error: "No answer. Check Stripe before refunding again." },
      { orderId: o.id, amountCents: 1100, status: "sending", provider: "sola", createdAt: ago(11) },
      { orderId: o.id, amountCents: 1200, status: "failed", provider: "sola", error: "Sola says: declined" },
      { orderId: o.id, amountCents: 1300, status: "failed", provider: "stripe", stripeRefundId: "re_late", error: "Failed at Stripe after it was recorded: lost" },
    ]);
    const k = (await mine(o.id)).map((r) => r.kind);
    expect(k.filter((x) => x === "refundUnknown")).toHaveLength(2);
    expect(k.filter((x) => x === "refundFailed")).toHaveLength(2);
    // audit (Dec 3, 2026): the minutes before a sending refund counts as stuck are editable (10 = as before)
    expect((await mine(o.id)).find((r) => r.note.includes("sending for over"))?.note).toContain("over 10 minutes");
    h.s = { ...h.s, paymentExceptionsStuckMinutes: "15" };
    expect((await mine(o.id)).filter((r) => r.kind === "refundUnknown")).toHaveLength(1);
    h.s = { ...h.s, paymentExceptionsStuckMinutes: "5" };
    expect((await mine(o.id)).find((r) => r.note.includes("sending for over"))?.note).toContain("over 5 minutes");
    h.s = { ...h.s, paymentExceptionsStuckMinutes: "10" };
    // a refund that went through at the card company but was not fully saved
    const o2 = await order({ paidCents: 5000, refundedCents: 0 });
    await book(o2.id, 5000);
    await db.insert(schema.orderRefunds).values({ orderId: o2.id, amountCents: 5000, status: "succeeded", provider: "sola", stripeRefundId: "sola:77", error: "Refunded at the card company, but not fully saved here: db down" });
    const rows = await mine(o2.id);
    expect(rows).toHaveLength(1);
    const ns = rows.find((r) => r.kind === "refundNotSaved");
    expect(ns).toMatchObject({ orderId: o2.id, amountCents: 5000, ref: "sola:77" });
  });

  it("overpaid (second payment) and underpaid (Needs Attention)", async () => {
    const over = await order({ paidCents: 20000, notes: "Second payment of $100.00 (sola, R2) on an order already paid in full: refund it. " });
    await book(over.id, 20000);
    const under = await order({ status: "NEEDS_ATTENTION", paidCents: 4000 });
    await book(under.id, 4000);
    // refunded back down to the total: no longer overpaid
    const fixed = await order({ paidCents: 12000, refundedCents: 2000 });
    await db.insert(schema.bookEntries).values([{ entryDate: "2026-12-01", kind: "income", amountCents: 12000, orderId: fixed.id }, { entryDate: "2026-12-01", kind: "refund", amountCents: 2000, orderId: fixed.id }]);
    const rows = await mine(over.id, under.id, fixed.id);
    expect(rows.filter((r) => r.kind === "overpaid")).toEqual([expect.objectContaining({ orderId: over.id, amountCents: 10000, note: expect.stringContaining("second payment") })]);
    expect(rows.filter((r) => r.kind === "underpaid")).toEqual([expect.objectContaining({ orderId: under.id, amountCents: 6000 })]);
    expect(rows.some((r) => r.orderId === fixed.id)).toBe(false);
  });

  it("Stripe disputes (chargebacks), except won", async () => {
    const o = await order({ paidCents: 10000, stripePaymentId: "pi_1" });
    await book(o.id, 10000);
    await db.insert(schema.orderDisputes).values([
      { stripeDisputeId: "dp_open", orderId: o.id, amountCents: 10000, reason: "fraudulent", status: "needs_response" },
      { stripeDisputeId: "dp_won", orderId: o.id, amountCents: 10000, status: "won" },
    ]);
    const rows = (await mine(o.id)).filter((r) => r.kind === "dispute");
    expect(rows.map((r) => r.ref)).toEqual(["dp_open"]);
  });

  it("activity log: Stripe notice failed or stuck, Sola notice never came, approved with no reference, not found, given back, orphan charges", async () => {
    const flagged = await order({ status: "NEEDS_ATTENTION" });
    const notFound = await order({ status: "NEEDS_ATTENTION" });
    const settled = await order({ status: "CANCELLED" });
    const paid = await order({ paidCents: 10000 });
    await book(paid.id, 10000);
    await db.insert(schema.auditLog).values([
      { action: "stripe.event", entityType: "stripe_event", entityId: "evt_failed", after: { status: "failed", type: "charge.refunded" } },
      { action: "stripe.event", entityType: "stripe_event", entityId: "evt_stuck", after: { status: "processing", type: "charge.dispute.created" }, createdAt: ago(15) },
      { action: "stripe.event", entityType: "stripe_event", entityId: "evt_busy", after: { status: "processing", type: "x" }, createdAt: ago(1) },
      { action: "stripe.event", entityType: "stripe_event", entityId: "evt_done", after: { status: "done", type: "x" } },
      { action: "payment.sola_report_recorded", entityType: "order", entityId: String(paid.id), after: { solaRef: "S9", cents: 10000, source: "sweep" } },
      { action: "payment.approved_no_ref", entityType: "order", entityId: String(flagged.id), after: { cents: 5000 } },
      { action: "payment.approved_no_ref", entityType: "order", entityId: String(settled.id), after: { cents: 5000 } },
      { action: "payment.card_approved_not_found", entityType: "order", entityId: String(notFound.id), after: { note: "not in Sola" } },
      { action: "payment.sola_found_given_back", entityType: "order", entityId: String(paid.id), after: { solaRef: "GB1", cents: 3000 } },
      { action: "payment.unmatched_phone_charges", entityType: "system", entityId: null, after: { refs: ["UM1", "UM2"] } },
    ]);
    const all = await listPaymentExceptions(now);
    const rows = all.filter((r) => r.orderId === null || [flagged.id, notFound.id, settled.id, paid.id].includes(r.orderId));
    const by = (k: ExceptionKind) => rows.filter((r) => r.kind === k);
    expect(by("stripeNotice").map((r) => r.ref).sort()).toEqual(["evt_failed", "evt_stuck"]);
    expect(by("missingNotice")).toEqual([expect.objectContaining({ orderId: paid.id, amountCents: 10000, ref: "S9" })]);
    expect(by("approvedNoRef").map((r) => r.orderId)).toEqual([flagged.id]);
    expect(by("approvedNotFound").map((r) => r.orderId)).toEqual([notFound.id]);
    expect(by("givenBackInSola")).toEqual([expect.objectContaining({ ref: "GB1", amountCents: 3000 })]);
    expect(by("orphanCharge").map((r) => r.ref).sort()).toEqual(["UM1", "UM2"]);
  });

  it("phone card payments not settled, books mismatch and unmatched bank deposits", async () => {
    const o = await order({ paidCents: 10000 });
    await book(o.id, 8000);
    await db.insert(schema.phonepayAttempts).values([
      { orderId: o.id, callSid: "CA1", amountCents: 12000, result: "wrong_amount_not_voided", solaRef: "W1" },
      { orderId: o.id, callSid: "CA2", amountCents: 10000, result: "paid", solaRef: "P1" },
    ]);
    await db.insert(schema.bookBankLines).values([
      { lineDate: now.toISOString().slice(0, 10), description: "Deposit 123", amountCents: 45000 },
      { lineDate: now.toISOString().slice(0, 10), description: "Fee", amountCents: -500 },
      { lineDate: now.toISOString().slice(0, 10), description: "Matched", amountCents: 1000, status: "matched" },
    ]);
    const rows = (await listPaymentExceptions(now)).filter((r) => r.orderId === o.id || r.kind === "unmatchedDeposit");
    expect(rows.filter((r) => r.kind === "phoneCaptureFailed")).toEqual([expect.objectContaining({ ref: "W1", amountCents: 12000 })]);
    expect(rows.filter((r) => r.kind === "booksMismatch")).toEqual([expect.objectContaining({ orderId: o.id, amountCents: 2000 })]);
    expect(rows.filter((r) => r.kind === "unmatchedDeposit")).toEqual([expect.objectContaining({ amountCents: 45000 })]);
  });

  it("newest first, grouped by kind, and never calls Sola or Stripe", async () => {
    const o = await order({ paidCents: 10000 });
    await book(o.id, 10000);
    await db.insert(schema.orderRefunds).values([
      { orderId: o.id, amountCents: 100, status: "failed", provider: "sola", createdAt: ago(60) },
      { orderId: o.id, amountCents: 200, status: "failed", provider: "sola", createdAt: ago(5) },
      { orderId: o.id, amountCents: 300, status: "unknown", provider: "sola", createdAt: ago(30) },
    ]);
    const rows = await mine(o.id);
    expect(rows.map((r) => r.amountCents)).toEqual([200, 300, 100]);
    expect(groupExceptions(rows).map((g) => [g.label, g.rows.length])).toEqual([["Refund With No Answer", 1], ["Refund Failed", 2]]);
    expect(h.fetches).toBe(0);
  });
});

describe("Dashboard numbers", () => {
  it("payments due, deposits received (last 30 days), offline awaiting review not tracked yet, exceptions count", async () => {
    h.s = { paymentExceptionsOn: true };
    const before = (await paymentDashboardNumbers(now))!;
    const a = await order({ status: "CONFIRMED", paidCents: 4000 }); // 60.00 due (a deposit)
    await book(a.id, 4000);
    await order({ status: "PENDING_PAYMENT" }); // 100.00 due
    const done = await order({ status: "CONFIRMED", paidCents: 10000 });
    await book(done.id, 10000);
    await order({ status: "CANCELLED" }); // not due
    await db.insert(schema.auditLog).values([
      { action: "order.deposit_confirmed", entityType: "order", entityId: String(a.id), after: { depositCents: 3000, paidCents: 4000 } },
      { action: "order.deposit_confirmed", entityType: "order", entityId: "999", after: { depositCents: 3000, paidCents: 3000 }, createdAt: new Date(now.getTime() - 40 * 86_400_000) },
    ]);
    await db.insert(schema.orderRefunds).values({ orderId: done.id, amountCents: 100, status: "unknown", provider: "sola" });
    const after = (await paymentDashboardNumbers(now))!;
    expect(after.offlineAwaitingReview).toBeNull(); // review Off: not tracked (as before)
    // review On: the number of offline payments waiting for the Owner
    await db.insert(schema.auditLog).values({ action: "order.payment_recorded", entityType: "order", entityId: String(a.id), after: { cents: 500, method: "cash", awaitingReview: true } });
    const keep = h.s;
    h.s = { ...h.s, paymentExceptionsOn: true, offlineAwaitingReview: true };
    expect((await paymentDashboardNumbers(now))!.offlineAwaitingReview).toBe(1);
    h.s = keep;
    expect({ due: after.paymentsDueCents - before.paymentsDueCents, n: after.paymentsDueCount - before.paymentsDueCount, deposits: after.depositsReceivedCents - before.depositsReceivedCents, exceptions: after.exceptionsCount - before.exceptionsCount }).toEqual({ due: 16000, n: 2, deposits: 4000, exceptions: 1 });
  });
});
