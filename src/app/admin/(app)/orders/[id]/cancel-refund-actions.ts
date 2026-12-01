"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { canRefund } from "@/lib/refund-anytime";

import { CancelRefundError, confirmRefundOffer, declineRefundOffer, refundOffer, type RefundMode, type RefundOffer } from "@/lib/cancel-refund";
import { isDbId } from "@/lib/db-id";

/** Owner, or a Secretary the Owner allowed to refund (the same rule as the Refund box, Nov 30, 2026, 10:50 PM). */
async function requireRefunder() {
  const s = await requireAdmin();
  if (!(await canRefund(s))) throw new Error("Only the Owner (or a Secretary the Owner allowed) can refund.");
  return s;
}

/*
 * Decision (Abraham, Nov 30, 2026, 10:05 PM ET): cancel asks to refund. Owner, or a Secretary the Owner allowed, like every refund. The Admin
 * session's Edit Order screen may call these too (mode "edit", upToCents = how much the total went down).
 */
type R = { ok: boolean; message: string; notRefunded?: string[] };
const modeOk = (m: unknown): m is RefundMode => m === "cancel" || m === "edit";

export async function refundOfferAction(orderId: number, upToCents?: number): Promise<RefundOffer | null> {
  await requireRefunder();
  if (!isDbId(orderId)) return null;
  return refundOffer(orderId, typeof upToCents === "number" && Number.isFinite(upToCents) ? { upToCents: Math.max(0, Math.round(upToCents)) } : {});
}

export async function confirmRefundOfferAction(orderId: number, amounts: { ref: string; cents: number }[], mode: RefundMode): Promise<R> {
  const s = await requireRefunder();
  if (!isDbId(orderId) || !modeOk(mode) || !Array.isArray(amounts)) return { ok: false, message: "Order not found" };
  try {
    const r = await confirmRefundOffer(orderId, amounts.map((a) => ({ ref: String(a?.ref ?? ""), cents: Number(a?.cents) })), s.userId, mode);
    revalidatePath("/admin", "layout");
    const money = (c: number) => `$${(c / 100).toFixed(2)}`;
    const parts = [
      ...r.refunded.map((x) => `Refunded ${money(x.cents)}.`),
      ...r.failed.map((x) => `Not refunded (${money(x.cents)}): ${x.reason}`),
      ...(r.feeCents > 0 ? [`${money(r.feeCents)} kept as a cancellation fee.`] : []),
    ];
    return { ok: r.failed.length === 0, message: parts.join(" ") };
  } catch (e) {
    return { ok: false, message: e instanceof CancelRefundError ? `Not refunded: ${e.message}` : "Not refunded: something went wrong. Nothing was refunded." };
  }
}

export async function declineRefundOfferAction(orderId: number, mode: RefundMode): Promise<R> {
  const s = await requireRefunder();
  if (!isDbId(orderId) || !modeOk(mode)) return { ok: false, message: "Order not found" };
  const notRefunded = await declineRefundOffer(orderId, s.userId, mode);
  revalidatePath("/admin", "layout");
  return { ok: true, message: notRefunded.join(". "), notRefunded };
}
