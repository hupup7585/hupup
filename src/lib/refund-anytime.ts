import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * REFUND ANYTIME, ANY AMOUNT (Hark for Abraham, Nov 30, 2026, 10:50 PM ET).
 * Every order with money on it, in any status (Awaiting payment, Confirmed, Delivered, Picked up, Cancelled), can be
 * refunded at any time, any amount from $0.01 up to what is still refundable:
 *  - staff pick the payment (an order with several payments), type the amount (never filled in for them) and a reason;
 *  - a card payment is refunded through Sola (or Stripe) to the original card, by that payment's own reference
 *    (src/lib/refunds.ts refundOrder; Sola's own message is shown plainly when it refuses, e.g. a batch not settled);
 *  - a cash or check payment is recorded as a refund with method Cash / Check (no card company is asked);
 *  - never more than that payment still has, never more than the order still has (paid minus refunds);
 *  - each refund is written in the order's Status History with who did it and when, and shows in its payment list.
 * Who: the Owner, and a Secretary the Owner allowed (the "refunds" staff permission). Delivery never.
 */

export type RefundablePayment = {
  /** "card:<ref>" or "cash:<book entry id>" / "check:<book entry id>" */
  key: string;
  kind: "card" | "cash" | "check";
  provider: "stripe" | "sola" | null;
  ref: string | null;
  last4: string | null;
  paidCents: number;
  leftCents: number;
  label: string;
};

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Owner always; anyone else only with "Can Refund" ticked for their role or for them (Admin > Staff > Roles). */
export async function canRefund(s: { role: string; userId: number | null } | null | undefined): Promise<boolean> {
  if (!s) return false;
  if (s.role === "owner") return true;
  if (!s.userId) return false;
  const { can } = await import("@/lib/staff-perms");
  return can({ userId: s.userId, role: s.role as never }, "refunds");
}

/** Cash or check refunds already given on one cash / check payment (book entry). */
async function givenOnHandPayment(entryId: number): Promise<number> {
  const r = (await db.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM order_refunds WHERE stripe_refund_id LIKE ${`hand:${entryId}:%`} AND status <> 'failed'`)).rows[0] as { c: number } | undefined;
  return Number(r?.c ?? 0);
}

/** Each payment of the order that can still be refunded (card charges latest first, then cash and check). */
export async function refundablePayments(orderId: number): Promise<RefundablePayment[]> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return [];
  let orderLeft = Math.max(0, o.paidCents - o.refundedCents);
  const out: RefundablePayment[] = [];
  const { cardChargesLeft } = await import("@/lib/refunds");
  const { refundOffer } = await import("@/lib/cancel-refund");
  const offer = await refundOffer(orderId); // card charges with their card ending (latest first)
  const charges = (await cardChargesLeft(o)) ?? [];
  for (const c of offer?.cards ?? []) {
    const left = Math.min(c.leftCents, orderLeft);
    if (left <= 0) continue;
    orderLeft -= left;
    out.push({ key: `card:${c.ref}`, kind: "card", provider: c.provider, ref: c.ref, last4: c.last4, paidCents: charges.find((x) => x.ref === c.ref)?.leftCents ?? c.leftCents, leftCents: left, label: `Card${c.last4 ? ` ending ${c.last4}` : ""} (${c.provider === "stripe" ? "Stripe" : "Sola"}) · Sola ref ${c.ref}`.replace(" · Sola ref ch_", " · Stripe ref ch_").replace(" · Sola ref pi_", " · Stripe ref pi_") });
  }
  const hand = (await db.execute(sql`SELECT id, method, amount_cents FROM book_entries WHERE order_id = ${orderId} AND kind = 'income' AND method IN ('cash', 'check') AND corrects_id IS NULL AND NOT EXISTS (SELECT 1 FROM book_entries c WHERE c.corrects_id = book_entries.id) ORDER BY id`)).rows as { id: number; method: "cash" | "check"; amount_cents: number }[];
  for (const e of hand) {
    const left = Math.min(Number(e.amount_cents) - (await givenOnHandPayment(Number(e.id))), orderLeft);
    if (left <= 0) continue;
    orderLeft -= left;
    out.push({ key: `${e.method}:${e.id}`, kind: e.method, provider: null, ref: null, last4: null, paidCents: Number(e.amount_cents), leftCents: left, label: `${e.method === "cash" ? "Cash" : "Check"} payment of ${money(Number(e.amount_cents))}` });
  }
  return out;
}

/** The confirm screen's words: amount, card ending or way, order number. */
export function refundConfirmLines(p: Pick<RefundablePayment, "kind" | "last4" | "provider">, cents: number, orderNo: string): string[] {
  const to = p.kind === "card" ? `to the card ending ${p.last4 ?? "(not known)"} (${p.provider === "stripe" ? "Stripe" : "Sola"})` : `in ${p.kind}`;
  return [`Order number ${orderNo}`, `Refund ${money(cents)} ${to}? This cannot be undone.`];
}

export class RefundAnytimeError extends Error {}

/**
 * Refund one payment of an order. Card: through the card company to that payment (refundOrder, by its reference). Cash
 * or check: recorded only (a refund row, the books as money out by cash / check). Then the order's Status History gets
 * a line with who and when. Returns the refund row.
 */
export async function refundPayment(input: { orderId: number; key: string; cents: number; reason: string; userId: number | null; fetcher?: typeof fetch; mode?: string; /** Books' approved refund request (the Money Guard checks it is this exact one) */ approvalId?: number | null }) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new RefundAnytimeError("Write the reason for the refund.");
  if (!Number.isInteger(input.cents) || input.cents < 1) throw new RefundAnytimeError("Enter the amount to refund (at least $0.01).");
  const pays = await refundablePayments(input.orderId);
  const p = pays.find((x) => x.key === input.key);
  if (!p) throw new RefundAnytimeError("Choose the payment to refund. Nothing is left to refund on it.");
  if (input.cents > p.leftCents) throw new RefundAnytimeError(`At most ${money(p.leftCents)} can be refunded on this payment.`);
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, input.orderId)).limit(1);
  if (!o) throw new RefundAnytimeError("Order not found.");
  // Decision 88 / D17 (live): on a booking that stays booked, the refund is final or added back to the balance due
  const { refundBalanceMode } = await import("@/lib/balance-due");
  const mode = o.status !== "CANCELLED" ? refundBalanceMode(input.mode) : "final";
  let row: typeof schema.orderRefunds.$inferSelect | undefined;
  if (p.kind === "card") {
    const { refundOrder, RefundError } = await import("@/lib/refunds");
    try {
      row = await refundOrder(input.orderId, input.cents, input.userId, input.fetcher, { ref: p.ref!, mode, approvalId: input.approvalId ?? null });
    } catch (e) {
      throw new RefundAnytimeError(e instanceof RefundError ? e.message : "Something went wrong. Nothing was refunded.");
    }
  } else {
    // Phase plan item 4: the Owner-only amount applies to a cash or check refund too (empty = no limit, today)
    const overLimit = await (await import("@/lib/refunds")).refundAboveLimitRefusal(input.cents, input.userId, input.orderId);
    if (overLimit) throw new RefundAnytimeError(overLimit);
    // cash or check: no card company; the row is reserved inside the order's lock (never more than is left), then
    // recorded the same way as every refund (applyRefund: the order, the books with its method, the balance choice)
    const entryId = Number(p.key.split(":")[1]);
    const reserved = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM orders WHERE id = ${input.orderId} FOR UPDATE`);
      const [cur] = await tx.select().from(schema.orders).where(eq(schema.orders.id, input.orderId));
      const given = (await tx.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM order_refunds WHERE order_id = ${input.orderId} AND provider = ${p.kind} AND status <> 'failed' AND (stripe_refund_id LIKE ${`hand:${entryId}:%`} OR (stripe_refund_id IS NULL AND error = ${`hand:${entryId}`}))`)).rows[0] as { c: number };
      const left = Math.min(p.paidCents - Number(given?.c ?? 0), Math.max(0, cur.paidCents - cur.refundedCents));
      if (input.cents > left) throw new RefundAnytimeError(`At most ${money(Math.max(0, left))} can be refunded on this payment.`);
      const n = (await tx.select({ id: schema.orderRefunds.id }).from(schema.orderRefunds).where(like(schema.orderRefunds.stripeRefundId, `hand:${entryId}:%`))).length + 1;
      const [r] = await tx.insert(schema.orderRefunds).values({ orderId: input.orderId, amountCents: input.cents, status: "sending", source: "admin", provider: p.kind, balanceMode: mode, userId: input.userId, error: `hand:${entryId}` }).returning();
      return { id: r.id, refundId: `hand:${entryId}:${n}` };
    });
    const { applyRefund } = await import("@/lib/refunds");
    try {
      row = await applyRefund(o, { amountCents: input.cents, refundId: reserved.refundId, provider: p.kind, source: "admin", userId: input.userId, status: "succeeded", reservedId: reserved.id });
    } catch (e) {
      // audit (Dec 1, 2026): a cash or check refund that could not be saved never stays "sending" (that would block every
      // later refund of the order): no money moved through a card company, so it is marked failed and staff try again
      await db.update(schema.orderRefunds).set({ status: "failed", error: `Not saved: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) }).where(and(eq(schema.orderRefunds.id, reserved.id), eq(schema.orderRefunds.status, "sending")));
      throw new RefundAnytimeError("The refund could not be saved. Nothing was recorded; please try again.");
    }
    await db.update(schema.orderRefunds).set({ error: null }).where(eq(schema.orderRefunds.id, reserved.id));
  }
  // Status History: who refunded and when (the status itself does not change)
  await logRefundInHistory(input.orderId, row!, p.kind === "card" ? (p.provider ?? "sola") : p.kind, input.userId, reason);
  await db.insert(schema.auditLog).values({ userId: input.userId, action: "order.refund_reason", entityType: "order", entityId: String(input.orderId), after: { key: input.key, cents: input.cents, reason } });
  return row!;
}

/** "Refunded $X.XX (way) · Sola ref …" for each refund given on the order, oldest first (the order's payment list). */
export async function refundLines(orderId: number): Promise<{ at: Date; text: string }[]> {
  const rows = await db.select().from(schema.orderRefunds).where(and(eq(schema.orderRefunds.orderId, orderId), inArray(schema.orderRefunds.status, ["succeeded", "pending"]))).orderBy(schema.orderRefunds.id);
  return rows.map((r) => {
    const way = r.provider === "stripe" ? "Card (Stripe)" : r.provider === "sola" ? "Card (Sola)" : r.provider === "cash" ? "Cash" : r.provider === "check" ? "Check" : r.provider;
    const id = r.stripeRefundId ?? "";
    const ref = id.startsWith("sola:") ? ` · Sola ref ${id.slice(5)}` : id.startsWith("re_") ? ` · Stripe ref ${id}` : "";
    return { at: r.createdAt, text: `${r.status === "pending" ? "Refund pending" : "Refunded"} ${money(r.amountCents)} (${way})${ref}` };
  });
}

/**
 * One Status History line for a refund given on the order: "Refunded $X.XX (way) · Sola ref ...: reason", with the staff
 * member and the time. Used by the Refund box and by the cancel question (audit, Dec 1, 2026: every refund, either way).
 */
export async function logRefundInHistory(orderId: number, row: { status: string; amountCents: number; stripeRefundId: string | null }, provider: string, userId: number | null, reason: string) {
  const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return;
  const done = row.status === "succeeded" || row.status === "pending";
  const way = provider === "stripe" ? "Card (Stripe)" : provider === "sola" ? "Card (Sola)" : provider === "cash" ? "Cash" : provider === "check" ? "Check" : provider;
  const id = row.stripeRefundId ?? "";
  const refundRef = id.startsWith("sola:") ? ` · Sola ref ${id.slice(5)}` : id.startsWith("re_") ? ` · Stripe ref ${id}` : "";
  await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: o.status, toStatus: o.status, userId, reason: `${done ? "Refunded" : "Refund sent"} ${money(row.amountCents)} (${way})${refundRef}: ${reason}`.slice(0, 500) });
}
