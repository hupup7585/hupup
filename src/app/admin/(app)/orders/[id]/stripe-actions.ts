"use server";

import { isDbId } from "@/lib/db-id";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireOwner } from "@/lib/auth";
import { parseMoneyToCents } from "@/lib/money";
import { sendDisputeEvidence } from "@/lib/stripe-ops";
import { RefundError, refundOrder } from "@/lib/refunds";
import { orderPath } from "@/lib/order-path";
import { refundBalanceMode } from "@/lib/balance-due";

type R = { ok: boolean; message: string; needReason?: boolean };

/** Refund full or part of a Stripe phone payment (Owner only; the button asks to confirm first). */
export async function refundAction(orderId: number, kind: "full" | "part", amount: string, mode?: string, reason?: string): Promise<R> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found" }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireOwner();
  const cents = kind === "full" ? "full" : parseMoneyToCents(amount);
  if (cents === null) return { ok: false, message: "Enter the amount to refund." };
  // Website-First (Dec 3, 2026): a refund needs a reason (Admin switch refundReasonRequired, Off = today)
  const why = String(reason ?? "").trim().slice(0, 300);
  const { getSettings } = await import("@/lib/settings");
  if (!why && (await getSettings()).refundReasonRequired === true) return { ok: false, needReason: true, message: "Not refunded yet: write the reason for the refund, then Confirm." };
  try {
    const r = await refundOrder(orderId, cents, s.userId, undefined, refundBalanceMode(mode)); // decision 88 / D17
    if (why) await logRefundReason(orderId, r.amountCents, why, s.userId ?? null).catch((e) => console.error("[refund reason]", e));
    revalidatePath("/admin", "layout");
    return { ok: true, message: `Refunded $${(r.amountCents / 100).toFixed(2)}.` };
  } catch (e) {
    revalidatePath("/admin", "layout");
    return { ok: false, message: e instanceof RefundError ? `Not refunded: ${e.message}` : "Not refunded: something went wrong. Nothing was refunded." };
  }
}

/**
 * Refund anytime, any amount (Hark for Abraham, Nov 30, 2026, 10:50 PM ET): one payment of the order, the amount and
 * reason typed by staff. Owner, or a Secretary the Owner allowed (the "refunds" staff permission); never Delivery.
 */
export async function refundPaymentAction(orderId: number, key: string, amount: string, reason: string, mode?: string): Promise<R> {
  const s = await requireAdmin();
  const { canRefund, refundPayment, RefundAnytimeError } = await import("@/lib/refund-anytime");
  if (!(await canRefund(s))) return { ok: false, message: "Not refunded: only the Owner (or a Secretary the Owner allowed) can refund." };
  const { isDbId } = await import("@/lib/db-id");
  if (!isDbId(orderId) || typeof key !== "string") return { ok: false, message: "Order not found" };
  const cents = parseMoneyToCents(String(amount ?? ""));
  if (cents === null) return { ok: false, message: "Enter the amount to refund (at least $0.01)." };
  try {
    const r = await refundPayment({ orderId, key, cents, reason: String(reason ?? ""), userId: s.userId ?? null, mode: refundBalanceMode(mode) }); // decision 88 / D17
    revalidatePath("/admin", "layout");
    return { ok: true, message: `${r.status === "pending" ? "Refund sent" : "Refunded"} $${(r.amountCents / 100).toFixed(2)}.` };
  } catch (e) {
    revalidatePath("/admin", "layout");
    return { ok: false, message: e instanceof RefundAnytimeError ? `Not refunded: ${e.message}` : "Not refunded: something went wrong. Nothing was refunded." };
  }
}

export async function disputeEvidenceAction(orderId: number, disputeRowId: number): Promise<R> {
  if (!isDbId(disputeRowId)) return { ok: false, message: "Not found" }; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireOwner();
  try {
    await sendDisputeEvidence(disputeRowId, s.userId);
    revalidatePath(orderPath(orderId));
    return { ok: true, message: "Proof sent to Stripe." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** The reason typed on the refund question: one Status History line and one audit row (never blocks the refund). */
async function logRefundReason(orderId: number, cents: number, reason: string, userId: number | null) {
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId));
  if (o) await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: o.status, toStatus: o.status, userId, reason: `Refunded $${(cents / 100).toFixed(2)}: ${reason}`.slice(0, 500) });
  await db.insert(schema.auditLog).values({ userId, action: "order.refund_reason", entityType: "order", entityId: String(orderId), after: { cents, reason } });
}
