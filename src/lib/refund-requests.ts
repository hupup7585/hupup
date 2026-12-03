import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026), rule 4, and the Additional Requirements, part 2: every refund needs the Owner's
 * approval of that exact refund, every time, whatever the amount.
 *
 * Books Options, "Who Approves Refunds" (booksRefundApproval):
 *  - "" (rule 4, mandatory): the Owner's own click on the refund's confirm screen is the approval of that refund.
 *    Anyone else with "Can Refund" only prepares a request; nothing is refunded until the Owner approves it here.
 *  - "allowedSecretary": the earlier decision (Nov 30, 2026): a Secretary the Owner allowed refunds directly. Owner only
 *    to choose; it goes against rule 4, so only with Abraham's yes.
 * A request is used once: approving claims it (pending to approving) before any money moves, so a second click, a
 * second tab or a retry can never refund twice. A failed refund is never retried by itself; a new request is needed.
 * The refund itself still checks the amount left on that payment (never more than was collected less earlier refunds)
 * and goes back only to the original payment.
 */
export type RefundApprovalMode = "owner" | "allowedSecretary";
export class RefundRequestError extends Error {}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

export async function refundApprovalMode(): Promise<RefundApprovalMode> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksRefundApproval");
  return v === "allowedSecretary" ? "allowedSecretary" : "owner";
}

/** True when this person's refund must wait for the Owner (anyone but the Owner, unless the earlier rule is chosen). */
export async function mustRequest(s: { role: string }): Promise<boolean> {
  if (s.role === "owner") return false;
  return (await refundApprovalMode()) === "owner";
}

/** Staff prepare a refund: checked like a refund (payment, amount left, reason), then held for the Owner. */
export async function requestRefund(input: { orderId: number; key: string; cents: number; reason: string; mode?: string | null; userId: number | null }) {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw new RefundRequestError("Write the reason for the refund.");
  if (!Number.isInteger(input.cents) || input.cents < 1) throw new RefundRequestError("Enter the amount to refund (at least $0.01).");
  const { refundablePayments } = await import("@/lib/refund-anytime");
  const p = (await refundablePayments(input.orderId)).find((x) => x.key === input.key);
  if (!p) throw new RefundRequestError("Choose the payment to refund. Nothing is left to refund on it.");
  if (input.cents > p.leftCents) throw new RefundRequestError(`At most ${money(p.leftCents)} can be refunded on this payment.`);
  const [same] = await db
    .select({ id: schema.refundRequests.id })
    .from(schema.refundRequests)
    .where(and(eq(schema.refundRequests.orderId, input.orderId), eq(schema.refundRequests.paymentKey, input.key), inArray(schema.refundRequests.status, ["pending", "approving"])))
    .limit(1);
  if (same) throw new RefundRequestError("A refund request on this payment is already waiting for the Owner.");
  const [row] = await db
    .insert(schema.refundRequests)
    .values({ orderId: input.orderId, paymentKey: input.key, amountCents: input.cents, reason: reason.slice(0, 500), balanceMode: input.mode ?? null, requestedBy: input.userId })
    .returning();
  await db.insert(schema.auditLog).values({ userId: input.userId, action: "refund.requested", entityType: "order", entityId: String(input.orderId), after: { requestId: row.id, key: input.key, cents: input.cents, reason } });
  await tellOwner(row.id).catch(() => null);
  return row;
}

/** An email to the Owner (Admin words, not customer words): a refund waits for approval. */
async function tellOwner(id: number) {
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  const f = await refundRequestFacts(id);
  if (!f) return;
  const { sendEmail } = await import("@/lib/notify");
  await sendEmail(to, `Refund request on order ${f.orderNo}: ${money(f.proposedCents)}`, [`${f.requestedBy ?? "Staff"} asks to refund ${money(f.proposedCents)} on order ${f.orderNo}.`, `Reason: ${f.reason}`, "", "Nothing is refunded until you approve it.", `${config.baseUrl()}/admin/bookkeeping?tab=refunds`].join("\n"));
}

/** The eight facts the Owner sees before approving (Additional Requirements, part 2). */
export async function refundRequestFacts(id: number) {
  const [r] = await db.select().from(schema.refundRequests).where(eq(schema.refundRequests.id, id)).limit(1);
  if (!r) return null;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)).limit(1);
  if (!o) return null;
  const [c] = o.customerId ? await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, o.customerId)) : [];
  const { refundablePayments } = await import("@/lib/refund-anytime");
  const p = (await refundablePayments(r.orderId)).find((x) => x.key === r.paymentKey) ?? null;
  const earlier = await db
    .select({ cents: schema.orderRefunds.amountCents, at: schema.orderRefunds.createdAt, status: schema.orderRefunds.status })
    .from(schema.orderRefunds)
    .where(and(eq(schema.orderRefunds.orderId, r.orderId), sql`${schema.orderRefunds.status} <> 'failed'`))
    .orderBy(schema.orderRefunds.id);
  const [inv] = await db.select({ number: schema.bookInvoices.number }).from(schema.bookInvoices).where(eq(schema.bookInvoices.orderId, r.orderId)).orderBy(desc(schema.bookInvoices.id)).limit(1);
  const [who] = r.requestedBy ? await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, r.requestedBy)) : [];
  const { orderNumber } = await import("@/lib/order-number");
  const kind = r.paymentKey.split(":")[0];
  return {
    id: r.id,
    status: r.status,
    orderId: r.orderId,
    orderNo: orderNumber(r.orderId),
    invoice: inv?.number ?? null,
    customer: c?.name ?? null,
    payment: p?.label ?? r.paymentKey,
    paidCents: p?.paidCents ?? o.paidCents,
    leftCents: p?.leftCents ?? 0,
    earlierRefunds: earlier.map((e) => ({ cents: e.cents, at: e.at, status: e.status })),
    earlierRefundsCents: earlier.reduce((t, e) => t + e.cents, 0),
    proposedCents: r.amountCents,
    reason: r.reason,
    destination: kind === "card" ? `Back to the same card${p?.last4 ? ` ending ${p.last4}` : ""} (the original payment only)` : kind === "cash" ? "Cash, handed back by hand" : "Check, written by hand",
    requestedBy: who?.name ?? null,
    requestedAt: r.requestedAt,
    error: r.error,
  };
}

export async function pendingRefundRequests() {
  const rows = await db.select({ id: schema.refundRequests.id }).from(schema.refundRequests).where(inArray(schema.refundRequests.status, ["pending", "approving", "failed"])).orderBy(schema.refundRequests.id);
  const out = [];
  for (const r of rows) {
    const f = await refundRequestFacts(r.id);
    if (f) out.push(f);
  }
  return out;
}

/** The Owner approves one exact request: claimed once, then refunded through the normal refund (amount checks there). */
export async function approveRefundRequest(id: number, s: { role: string; userId: number | null }, opts: { fetcher?: typeof fetch; amountCents?: number } = {}) {
  if (s.role !== "owner") throw new RefundRequestError("Only the Owner can approve a refund.");
  const [claimed] = await db
    .update(schema.refundRequests)
    .set({ status: "approving", decidedBy: s.userId, decidedAt: new Date() })
    .where(and(eq(schema.refundRequests.id, id), eq(schema.refundRequests.status, "pending")))
    .returning();
  if (!claimed) throw new RefundRequestError("This request was already decided. Nothing more was refunded.");
  // the approval is of this exact amount: a page showing an older amount refunds nothing
  if (opts.amountCents !== undefined && opts.amountCents !== claimed.amountCents) {
    await db.update(schema.refundRequests).set({ status: "pending", decidedBy: null, decidedAt: null }).where(eq(schema.refundRequests.id, id));
    throw new RefundRequestError("The amount does not match the request. Nothing was refunded.");
  }
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "refund.request_approved", entityType: "order", entityId: String(claimed.orderId), after: { requestId: id, key: claimed.paymentKey, cents: claimed.amountCents } });
  const { refundPayment } = await import("@/lib/refund-anytime");
  try {
    const row = await refundPayment({ orderId: claimed.orderId, key: claimed.paymentKey, cents: claimed.amountCents, reason: claimed.reason, userId: s.userId, fetcher: opts.fetcher, mode: claimed.balanceMode ?? undefined, approvalId: claimed.id });
    await db.update(schema.refundRequests).set({ status: "done", refundId: row.id }).where(eq(schema.refundRequests.id, id));
    return row;
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    // never retried by itself: the request stays failed; a new request is needed
    await db.update(schema.refundRequests).set({ status: "failed", error: msg }).where(eq(schema.refundRequests.id, id));
    throw new RefundRequestError(`Not refunded: ${msg}`);
  }
}

export async function declineRefundRequest(id: number, s: { role: string; userId: number | null }, note: string) {
  if (s.role !== "owner") throw new RefundRequestError("Only the Owner can decide a refund request.");
  const [r] = await db
    .update(schema.refundRequests)
    .set({ status: "declined", decidedBy: s.userId, decidedAt: new Date(), decisionNote: (note ?? "").trim().slice(0, 300) || null })
    .where(and(eq(schema.refundRequests.id, id), inArray(schema.refundRequests.status, ["pending", "failed"])))
    .returning();
  if (!r) throw new RefundRequestError("This request was already decided.");
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "refund.request_declined", entityType: "order", entityId: String(r.orderId), after: { requestId: id, note: r.decisionNote } });
  return r;
}
