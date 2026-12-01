"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { parseMoneyToCents } from "@/lib/money";
import { sendDisputeEvidence } from "@/lib/stripe-ops";
import { RefundError, refundOrder } from "@/lib/refunds";
import { orderPath } from "@/lib/order-path";
import { refundBalanceMode } from "@/lib/balance-due";

type R = { ok: boolean; message: string };

/** Refund full or part of a Stripe phone payment (Owner only; the button asks to confirm first). */
export async function refundAction(orderId: number, kind: "full" | "part", amount: string, mode?: string): Promise<R> {
  const s = await requireOwner();
  const cents = kind === "full" ? "full" : parseMoneyToCents(amount);
  if (cents === null) return { ok: false, message: "Enter the amount to refund." };
  try {
    const r = await refundOrder(orderId, cents, s.userId, undefined, refundBalanceMode(mode)); // decision 88 / D17
    revalidatePath("/admin", "layout");
    return { ok: true, message: `Refunded $${(r.amountCents / 100).toFixed(2)}.` };
  } catch (e) {
    revalidatePath("/admin", "layout");
    return { ok: false, message: e instanceof RefundError ? `Not refunded: ${e.message}` : "Not refunded: something went wrong. Nothing was refunded." };
  }
}

export async function disputeEvidenceAction(orderId: number, disputeRowId: number): Promise<R> {
  const s = await requireOwner();
  try {
    await sendDisputeEvidence(disputeRowId, s.userId);
    revalidatePath(orderPath(orderId));
    return { ok: true, message: "Proof sent to Stripe." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
