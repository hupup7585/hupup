import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { STRIPE_EVENT_ACTION } from "@/lib/stripe-events";

/**
 * Website-First Master Developer Specification p5 and p7, Complete Rental System p10 (Dec 3, 2026): the payment
 * exceptions list. One read-only list, Owner only (Admin > Payments > Payment Exceptions List), built only from what is
 * already stored here: refund rows, orders, Stripe disputes and notices, the activity log, phone card tries and bank
 * statement lines. Nothing here calls Sola or Stripe, and nothing charges, refunds, voids, records or deletes.
 *
 * Admin switch: paymentExceptionsOn (Payments), Off by default (today: no list, no Dashboard card, no queries).
 */
export const WINDOW_DAYS = 30;
/** Admin "Payment Exceptions List: Days to Look Back" (paymentExceptionsDays, 30 = as before; 1 to 365). */
export function windowDays(st: Record<string, unknown> | null | undefined): number {
  const n = Number(String(st?.paymentExceptionsDays ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : WINDOW_DAYS;
}
async function lookBackDays(): Promise<number> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return windowDays((await getSettings()) as unknown as Record<string, unknown>);
  } catch {
    return WINDOW_DAYS;
  }
}
const STUCK_MINUTES = 10;
/** Admin "Minutes Before a Refund Counts as Stuck" (paymentExceptionsStuckMinutes, 10 = as before; 1 to 1440). */
export function stuckMinutes(st: Record<string, unknown> | null | undefined): number {
  const n = Number(String(st?.paymentExceptionsStuckMinutes ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : STUCK_MINUTES;
}

export const EXCEPTION_KINDS = {
  refundUnknown: "Refund With No Answer",
  refundFailed: "Refund Failed",
  refundNotSaved: "Refund Made but Not Fully Saved",
  overpaid: "Paid More Than the Total",
  underpaid: "Paid Less Than the Total",
  dispute: "Chargeback or Dispute",
  stripeNotice: "Stripe Notice Not Handled",
  missingNotice: "Sola Notice Never Came",
  approvedNoRef: "Sola Approved With No Reference",
  approvedNotFound: "Card Approved but Not Found in Sola",
  givenBackInSola: "Refunded or Voided in Sola's Own Site",
  orphanCharge: "Sola Charge With No Order",
  phoneCaptureFailed: "Phone Card Payment Not Settled",
  booksMismatch: "Paid Amount and Books Differ",
  unmatchedDeposit: "Bank Deposit Not Matched",
} as const;
export type ExceptionKind = keyof typeof EXCEPTION_KINDS;

export type PaymentException = { kind: ExceptionKind; orderId: number | null; amountCents: number | null; ref: string | null; at: Date; note: string };

export type PaymentDashboardNumbers = {
  paymentsDueCents: number;
  paymentsDueCount: number;
  depositsReceivedCents: number;
  /** Offline payments awaiting the Owner's review mark; null while Admin "offlineAwaitingReview" is Off (no marks are made). */
  offlineAwaitingReview: number | null;
  exceptionsCount: number;
};

const on = (v: unknown) => v === true || v === "true";

/** The Admin switch (Off = today: nothing here runs). */
export async function paymentExceptionsOn(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return on(((await getSettings()) as unknown as Record<string, unknown>).paymentExceptionsOn);
  } catch {
    return false;
  }
}

const asDate = (v: unknown) => (v instanceof Date ? v : new Date(String(v)));
const num = (v: unknown) => Number(v ?? 0);
const auditOrderId = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** Every exception, newest first. Off: an empty list (no query runs). */
export async function listPaymentExceptions(now = new Date()): Promise<PaymentException[]> {
  if (!(await paymentExceptionsOn())) return [];
  return buildExceptions(now);
}

async function buildExceptions(now: Date): Promise<PaymentException[]> {
  const stuckMin = await (async () => {
    try {
      return stuckMinutes((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    } catch {
      return STUCK_MINUTES;
    }
  })();
  const STUCK_MS = stuckMin * 60_000;
  const since = new Date(now.getTime() - (await lookBackDays()) * 86_400_000);
  const out: PaymentException[] = [];

  // 1. Refunds (src/lib/refunds.ts): no answer from the card company, still sending after 10 minutes, failed, or made
  // at the card company but not fully saved here
  const refunds = await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.status, ["unknown", "sending", "failed", "succeeded", "pending"]));
  for (const r of refunds) {
    const base = { orderId: r.orderId, amountCents: r.amountCents, ref: r.stripeRefundId, at: r.createdAt };
    if (r.status === "unknown") out.push({ ...base, kind: "refundUnknown", note: r.error ?? `The ${r.provider} refund got no answer: check it there before refunding again.` });
    else if (r.status === "sending" && now.getTime() - r.createdAt.getTime() > STUCK_MS) out.push({ ...base, kind: "refundUnknown", note: `The ${r.provider} refund has been sending for over ${stuckMin} minute${stuckMin === 1 ? "" : "s"}: check it there before refunding again.` });
    else if (r.status === "failed" && r.createdAt >= since) out.push({ ...base, kind: "refundFailed", note: r.error ?? "The refund failed." });
    else if ((r.status === "succeeded" || r.status === "pending") && (r.error ?? "").startsWith("Refunded at the card company, but not fully saved")) out.push({ ...base, kind: "refundNotSaved", note: r.error ?? "" });
  }
  // a refund that failed at Stripe after it was recorded (payment.refund_failed_later) is already its row turned "failed"

  // 2. Orders paid more or less than their total (src/lib/orders.ts markPaid). Money given back is not counted as paid.
  const odd = await db
    .select({ id: schema.orders.id, status: schema.orders.status, total: schema.orders.totalCents, subtotal: schema.orders.subtotalCents, paid: schema.orders.paidCents, refunded: schema.orders.refundedCents, ref: schema.orders.solaRefNum, stripe: schema.orders.stripePaymentId, notes: schema.orders.notes, at: schema.orders.updatedAt })
    .from(schema.orders)
    .where(
      sql`(${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED') AND COALESCE(${schema.orders.totalCents}, ${schema.orders.subtotalCents}) > 0 AND ${schema.orders.paidCents} - ${schema.orders.refundedCents} > COALESCE(${schema.orders.totalCents}, ${schema.orders.subtotalCents}))
        OR (${schema.orders.status} = 'NEEDS_ATTENTION' AND ${schema.orders.paidCents} - ${schema.orders.refundedCents} > 0 AND ${schema.orders.paidCents} - ${schema.orders.refundedCents} < COALESCE(${schema.orders.totalCents}, ${schema.orders.subtotalCents}))`,
    );
  for (const o of odd) {
    const owed = o.total ?? o.subtotal;
    const net = o.paid - o.refunded;
    const ref = o.ref ?? o.stripe ?? null;
    if (net > owed) {
      const second = /Second payment of/.test(o.notes ?? "");
      out.push({ kind: "overpaid", orderId: o.id, amountCents: net - owed, ref, at: o.at, note: `Paid ${formatMoney(net)} of a ${formatMoney(owed)} total${second ? " (a second payment on an order already paid in full)" : ""}: check it and refund the difference if it was not meant as a tip.` });
    } else out.push({ kind: "underpaid", orderId: o.id, amountCents: owed - net, ref, at: o.at, note: `Paid ${formatMoney(net)} of ${formatMoney(owed)}; the order is marked Needs Attention.` });
  }

  // 3. Stripe disputes (chargebacks), except the ones won or closed as a warning
  const disputes = await db.select().from(schema.orderDisputes).where(sql`${schema.orderDisputes.status} NOT IN ('won', 'warning_closed')`);
  for (const d of disputes) {
    out.push({ kind: "dispute", orderId: d.orderId, amountCents: d.amountCents, ref: d.stripeDisputeId, at: d.updatedAt, note: `Stripe dispute, ${d.status.replace(/_/g, " ")}${d.reason ? ` (${d.reason.replace(/_/g, " ")})` : ""}${d.evidenceSentAt ? "; proof sent" : d.evidenceDueBy ? `; send proof by ${d.evidenceDueBy.toISOString().slice(0, 10)}` : ""}.` });
  }

  // 4. Activity log lines of the last 30 days (Stripe notices, Sola notices, the Sola report, unmatched charges)
  const actions = [STRIPE_EVENT_ACTION, "payment.sola_report_recorded", "payment.approved_no_ref", "payment.card_approved_not_found", "payment.sola_found_given_back", "payment.unmatched_phone_charges"];
  const logs = await db
    .select({ id: schema.auditLog.id, action: schema.auditLog.action, entityId: schema.auditLog.entityId, after: schema.auditLog.after, at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, actions), gte(schema.auditLog.createdAt, since)))
    .orderBy(desc(schema.auditLog.id));
  // orders flagged Needs Attention by a Sola notice: listed only while still Needs Attention
  const flaggedIds = [...new Set(logs.filter((l) => l.action === "payment.approved_no_ref" || l.action === "payment.card_approved_not_found").map((l) => auditOrderId(l.entityId)).filter((x): x is number => x !== null))];
  const stillFlagged = new Set(
    flaggedIds.length ? (await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, flaggedIds), eq(schema.orders.status, "NEEDS_ATTENTION")))).map((o) => o.id) : [],
  );
  const stripeSeen = new Set<string>();
  for (const l of logs) {
    const a = (l.after ?? {}) as Record<string, unknown>;
    const orderId = auditOrderId(l.entityId);
    if (l.action === STRIPE_EVENT_ACTION) {
      // the latest line per Stripe event decides (src/lib/stripe-events.ts): failed, or still processing after 10 minutes
      if (!l.entityId || stripeSeen.has(l.entityId)) continue;
      stripeSeen.add(l.entityId);
      const st = String(a.status ?? "");
      if (st === "failed" || (st === "processing" && now.getTime() - l.at.getTime() > STUCK_MS)) out.push({ kind: "stripeNotice", orderId: null, amountCents: null, ref: l.entityId, at: l.at, note: `Stripe notice ${String(a.type ?? "")} ${st === "failed" ? "failed" : "is stuck"}; Stripe sends it again until it is handled.` });
    } else if (l.action === "payment.sola_report_recorded") {
      out.push({ kind: "missingNotice", orderId, amountCents: typeof a.cents === "number" ? a.cents : null, ref: a.solaRef ? String(a.solaRef) : null, at: l.at, note: `Sola's notice for this sale never came; it was recorded from Sola's report${a.source ? ` (${String(a.source)})` : ""}.` });
    } else if (l.action === "payment.approved_no_ref") {
      if (orderId !== null && stillFlagged.has(orderId)) out.push({ kind: "approvedNoRef", orderId, amountCents: typeof a.cents === "number" ? a.cents : null, ref: null, at: l.at, note: "Sola said approved but sent no reference: check it in Sola, then record it with its Ref # or release the order." });
    } else if (l.action === "payment.card_approved_not_found") {
      if (orderId !== null && stillFlagged.has(orderId)) out.push({ kind: "approvedNotFound", orderId, amountCents: null, ref: null, at: l.at, note: String(a.note ?? "Sola returned approved, but the sale was not found in Sola's records.") });
    } else if (l.action === "payment.sola_found_given_back") {
      out.push({ kind: "givenBackInSola", orderId, amountCents: typeof a.cents === "number" ? a.cents : null, ref: a.solaRef ? String(a.solaRef) : null, at: l.at, note: String(a.note ?? "Approved in Sola, then refunded or voided in Sola, so it was not recorded as paid.") });
    } else if (l.action === "payment.unmatched_phone_charges") {
      for (const ref of Array.isArray(a.refs) ? a.refs : []) out.push({ kind: "orphanCharge", orderId: null, amountCents: null, ref: String(ref), at: l.at, note: "An approved Sola phone charge with no order or phone try: find it in Sola and the call log." });
    }
  }

  // 5. Phone card tries that charged the wrong amount and could not be voided, or could not be checked
  const tries = await db
    .select()
    .from(schema.phonepayAttempts)
    .where(and(inArray(schema.phonepayAttempts.result, ["wrong_amount_not_voided", "check_failed"]), gte(schema.phonepayAttempts.startedAt, since)));
  for (const t of tries) {
    out.push({ kind: "phoneCaptureFailed", orderId: t.orderId, amountCents: t.amountCents, ref: t.solaRef, at: t.startedAt, note: t.result === "wrong_amount_not_voided" ? "A phone card payment of the wrong amount could not be voided: check it in Sola." : "A phone card payment could not be checked in Sola: check it there." });
  }

  // 6. Paid on the order versus the books, and refunds above paid (src/lib/order-reconcile.ts, read only)
  const { reconcileOrders } = await import("@/lib/order-reconcile");
  for (const m of (await reconcileOrders()).filter((x) => x.check !== "total")) {
    out.push({ kind: "booksMismatch", orderId: m.id, amountCents: Math.abs(m.expectedCents - m.actualCents), ref: null, at: now, note: m.note });
  }

  // 7. Money in on the bank statement (last 30 days) not matched to the books
  const sinceDay = since.toISOString().slice(0, 10);
  const bank = await db
    .select()
    .from(schema.bookBankLines)
    .where(and(eq(schema.bookBankLines.status, "unmatched"), sql`${schema.bookBankLines.amountCents} > 0`, sql`${schema.bookBankLines.lineDate} >= ${sinceDay}`));
  for (const b of bank) out.push({ kind: "unmatchedDeposit", orderId: null, amountCents: b.amountCents, ref: null, at: asDate(`${b.lineDate}T12:00:00Z`), note: `${b.account === "card" ? "Card" : "Bank"} statement line not matched: ${b.description}.` });

  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** The four Dashboard numbers. Off: null (no query runs). */
export async function paymentDashboardNumbers(now = new Date()): Promise<PaymentDashboardNumbers | null> {
  if (!(await paymentExceptionsOn())) return null;
  const due = (
    await db.execute(sql`SELECT COALESCE(SUM(b), 0)::int AS cents, COUNT(*)::int AS n FROM (
      SELECT COALESCE(total_cents, subtotal_cents) + refund_due_again_cents - paid_cents AS b FROM orders
      WHERE status IN ('CONFIRMED', 'PENDING_PAYMENT')) x WHERE b > 0`)
  ).rows[0] as { cents?: unknown; n?: unknown } | undefined;
  const since = new Date(now.getTime() - (await lookBackDays()) * 86_400_000);
  const deposits = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.deposit_confirmed"), gte(schema.auditLog.createdAt, since)));
  return {
    paymentsDueCents: num(due?.cents),
    paymentsDueCount: num(due?.n),
    depositsReceivedCents: deposits.reduce((s, d) => s + num((d.after as { paidCents?: number } | null)?.paidCents), 0),
    // the review count once Offline Payments Wait for Owner Review is on (Off: not tracked, as before)
    offlineAwaitingReview: await (async () => {
      const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
      if (!(st.offlineAwaitingReview === true || st.offlineAwaitingReview === "true")) return null;
      return (await import("@/lib/offline-payments")).offlineAwaitingReviewCount();
    })(),
    exceptionsCount: (await buildExceptions(now)).length,
  };
}

/** For the page: the list grouped by kind (in the order of EXCEPTION_KINDS), each group newest first. */
export function groupExceptions(list: PaymentException[]): { kind: ExceptionKind; label: string; rows: PaymentException[] }[] {
  return (Object.keys(EXCEPTION_KINDS) as ExceptionKind[]).map((kind) => ({ kind, label: EXCEPTION_KINDS[kind], rows: list.filter((r) => r.kind === kind) })).filter((g) => g.rows.length);
}
