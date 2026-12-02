import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * REFUND ANYTIME, ANY AMOUNT (Hark for Abraham, Nov 30, 2026, 10:50 PM ET): any order with money on it, any status, any
 * amount from $0.01 up to what the chosen payment still has; card through Sola / Stripe by that payment's reference,
 * cash or check recorded; a confirm screen first; Status History says who and when; Owner (and a Secretary the Owner
 * allowed), never Delivery. Sandbox Sola only; no real order is refunded.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { canRefund, refundConfirmLines, refundLines, refundPayment, refundablePayments } from "@/lib/refund-anytime";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
});

/** A fake Sola: refunds approved unless `unsettled`; voids approved. Each call kept. */
function sola(opts: { unsettled?: boolean } = {}) {
  const calls: { cmd: string; ref: string; amount?: string }[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    calls.push({ cmd: b.xCommand, ref: b.xRefNum, amount: b.xAmount });
    if (b.xCommand === "cc:refund" && opts.unsettled) return new Response(JSON.stringify({ xResult: "E", xStatus: "Error", xError: "Original transaction not settled" }));
    return new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${calls.length}${Math.random().toString(36).slice(2, 6)}` }));
  }) as unknown as typeof fetch;
  return { f, calls };
}

/** An order with its payments in the books: [method, cents, ref, last4] each. */
async function paidOrder(pays: [string, number, string | null, string | null][], status: "CONFIRMED" | "CANCELLED" | "DELIVERED" = "CONFIRMED") {
  const paid = pays.reduce((n, p) => n + p[1], 0);
  const card = pays.filter((p) => p[2]).at(-1);
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: paid, totalCents: paid, paidCents: paid, paymentMethod: pays.at(-1)![0], solaRefNum: card?.[2] ?? null, cardLast4: card?.[3] ?? null }).returning();
  for (const [method, cents, ref, last4] of pays) {
    await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: cents, rentalCents: cents, method, ref, orderId: o.id, source: "auto" });
    if (ref && last4) await db.insert(schema.auditLog).values({ action: "payment.approved", entityType: "order", entityId: String(o.id), after: { orders: [o.id], result: "approved", cardLast4: last4, solaRef: ref } });
  }
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const history = async (id: number) => db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));

describe("refund anytime, any amount", () => {
  it("part of a card payment: Sola cc:refund by that payment's ref, the order and Status History updated with who", async () => {
    const id = await paidOrder([["sola", 8650, "11230184899", "4242"]]);
    const [p] = await refundablePayments(id);
    expect(p).toMatchObject({ key: "card:11230184899", kind: "card", last4: "4242", leftCents: 8650 });
    expect(refundConfirmLines(p, 2000, "1102")).toEqual(["Order number 1102", "Refund $20.00 to the card ending 4242 (Sola)? This cannot be undone."]);
    const { f, calls } = sola();
    await refundPayment({ orderId: id, key: p.key, cents: 2000, reason: "Customer asked", userId: 7, fetcher: f });
    expect(calls).toEqual([{ cmd: "cc:refund", ref: "11230184899", amount: "20.00" }]);
    expect((await order(id)).refundedCents).toBe(2000);
    const line = (await history(id)).find((x) => x.reason?.startsWith("Refunded $20.00 (Card (Sola)) · Sola ref R"));
    expect(line).toMatchObject({ userId: 7, toStatus: "CONFIRMED" });
    expect(line!.reason).toContain(": Customer asked");
    expect((await refundLines(id))[0].text).toMatch(/^Refunded \$20\.00 \(Card \(Sola\)\) · Sola ref R/);
  });

  it("two refunds on one payment, then the rest; never more than was paid", async () => {
    const id = await paidOrder([["sola", 10000, "S-TWO", "1111"]]);
    const { f } = sola();
    await refundPayment({ orderId: id, key: "card:S-TWO", cents: 3000, reason: "a", userId: 1, fetcher: f });
    await refundPayment({ orderId: id, key: "card:S-TWO", cents: 2500, reason: "b", userId: 1, fetcher: f });
    expect((await refundablePayments(id))[0].leftCents).toBe(4500);
    await expect(refundPayment({ orderId: id, key: "card:S-TWO", cents: 4501, reason: "c", userId: 1, fetcher: f })).rejects.toThrow("At most $45.00 can be refunded on this payment.");
    await refundPayment({ orderId: id, key: "card:S-TWO", cents: 4500, reason: "full rest", userId: 1, fetcher: f });
    expect((await order(id)).refundedCents).toBe(10000);
    expect(await refundablePayments(id)).toEqual([]);
  });

  it("the whole card payment at once (full refund)", async () => {
    const id = await paidOrder([["sola", 5000, "S-FULL", "2222"]]);
    await refundPayment({ orderId: id, key: "card:S-FULL", cents: 5000, reason: "full", userId: 1, fetcher: sola().f });
    expect((await order(id)).refundedCents).toBe(5000);
  });

  it("a batch Sola has not settled: the whole sale is voided; part of it shows Sola's own message and sends nothing more", async () => {
    const id = await paidOrder([["sola", 6000, "S-OPEN", "3333"]]);
    const part = sola({ unsettled: true });
    await expect(refundPayment({ orderId: id, key: "card:S-OPEN", cents: 1000, reason: "part", userId: 1, fetcher: part.f })).rejects.toThrow("Sola says: Original transaction not settled");
    expect(part.calls.map((c) => c.cmd)).toEqual(["cc:refund"]);
    const whole = sola({ unsettled: true });
    await refundPayment({ orderId: id, key: "card:S-OPEN", cents: 6000, reason: "whole", userId: 1, fetcher: whole.f });
    expect(whole.calls.map((c) => c.cmd)).toEqual(["cc:refund", "cc:void"]);
    expect((await order(id)).refundedCents).toBe(6000);
  });

  it("cash: recorded as a cash refund (no card company asked), in the books by cash; the card's own amount is untouched", async () => {
    const id = await paidOrder([["cash", 4000, null, null], ["sola", 6000, "S-MIX", "4444"]]);
    const pays = await refundablePayments(id);
    expect(pays.map((p) => [p.kind, p.leftCents])).toEqual([["card", 6000], ["cash", 4000]]);
    const cash = pays.find((p) => p.kind === "cash")!;
    expect(refundConfirmLines(cash, 1500, "1200")).toEqual(["Order number 1200", "Refund $15.00 in cash? This cannot be undone."]);
    const { f, calls } = sola();
    await refundPayment({ orderId: id, key: cash.key, cents: 1500, reason: "item missing", userId: 2, fetcher: f });
    expect(calls).toEqual([]);
    expect((await order(id)).refundedCents).toBe(1500);
    const books = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, id), eq(schema.bookEntries.kind, "refund")));
    expect(books.map((b) => [b.amountCents, b.method])).toEqual([[1500, "cash"]]);
    const after = await refundablePayments(id);
    expect(after.map((p) => [p.kind, p.leftCents])).toEqual([["card", 6000], ["cash", 2500]]);
    expect((await refundLines(id))[0].text).toBe("Refunded $15.00 (Cash)");
  });

  it("over-refund blocked: never more than the payment or the order still has; at least $0.01; a reason is needed", async () => {
    const id = await paidOrder([["check", 3000, null, null]]);
    const [p] = await refundablePayments(id);
    await expect(refundPayment({ orderId: id, key: p.key, cents: 3001, reason: "x", userId: 1 })).rejects.toThrow("At most $30.00 can be refunded on this payment.");
    await expect(refundPayment({ orderId: id, key: p.key, cents: 0, reason: "x", userId: 1 })).rejects.toThrow("at least $0.01");
    await expect(refundPayment({ orderId: id, key: p.key, cents: 100, reason: " ", userId: 1 })).rejects.toThrow("Write the reason for the refund.");
    expect((await order(id)).refundedCents).toBe(0);
  });

  it("a cancelled order (and a delivered one) refunds the same way", async () => {
    for (const st of ["CANCELLED", "DELIVERED"] as const) {
      const id = await paidOrder([["sola", 7000, `S-${st}`, "5555"]], st);
      await refundPayment({ orderId: id, key: `card:S-${st}`, cents: 700, reason: "fee kept", userId: 1, fetcher: sola().f });
      const o = await order(id);
      expect([o.status, o.refundedCents]).toEqual([st, 700]);
    }
  });

  it("who may refund: the Owner; anyone else only when the Owner allowed it (roles and permissions, Dec 1, 2026)", async () => {
    const [sec] = await db.insert(schema.adminUsers).values({ name: "Sec", phone: "+18455550199", role: "secretary", active: true }).returning();
    expect(await canRefund({ role: "owner", userId: 1 })).toBe(true);
    expect(await canRefund({ role: "secretary", userId: sec.id })).toBe(false);
    await db.insert(schema.userPermissionOverrides).values({ userId: sec.id, permission: "refunds", allowed: true });
    expect(await canRefund({ role: "secretary", userId: sec.id })).toBe(true);
    expect(await canRefund({ role: "delivery", userId: null })).toBe(false);
    expect(await canRefund(null)).toBe(false);
  });

  it("the Refund box: on every order with money, amount never filled in, a confirm screen before anything is sent", () => {
    const panel = readFileSync("src/app/admin/(app)/orders/[id]/RefundPanel.tsx", "utf8");
    expect(panel).toContain('const [amount, setAmount] = useState("");');
    expect(panel).not.toContain("Refund full");
    expect(panel).toContain("? This cannot be undone.");
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain('{o.paidCents > 0 && (await (await import("@/lib/refund-anytime")).canRefund(staff)) && (await (async () => {');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/stripe-actions.ts", "utf8")).toMatch(/export async function refundPaymentAction[\s\S]*?if \(!\(await canRefund\(s\)\)\)/);
  });
});
