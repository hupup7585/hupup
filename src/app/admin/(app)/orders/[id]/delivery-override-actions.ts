"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { parseHandAmount } from "@/lib/hand-price";
import { DeliveryOverrideError, setDeliveryOverride } from "@/lib/delivery-override";

export type DeliveryOverrideResult = { ok: boolean; message: string };

/** Payments decision Y2: the Owner sets this order's delivery price by hand, with a reason. Never charges or refunds. */
export async function setDeliveryOverrideAction(orderId: number, amount: string, reason: string): Promise<DeliveryOverrideResult> {
  const s = await requireOwner("/admin/orders/x");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can set a delivery price by hand." };
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  // recorded: setDeliveryOverride writes the auditLog row (order.delivery_override_set) with who, the amount and the reason
  const cents = parseHandAmount(String(amount ?? ""));
  if (cents === null) return { ok: false, message: "Write the delivery price in dollars and cents (for example: 10.00)." };
  return run(() => setDeliveryOverride(orderId, cents, String(reason ?? ""), { userId: s.userId, name: s.name, role: s.role }), orderId, "Saved. The delivery price is set by hand; sales tax follows. Nothing was charged.");
}

/** Back to the usual delivery price. */
export async function clearDeliveryOverrideAction(orderId: number): Promise<DeliveryOverrideResult> {
  const s = await requireOwner("/admin/orders/x");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can change a delivery price set by hand." };
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  // recorded: setDeliveryOverride writes the auditLog row (order.delivery_override_removed) with who and when
  return run(() => setDeliveryOverride(orderId, null, "", { userId: s.userId, name: s.name, role: s.role }), orderId, "Back to the usual delivery price.");
}

async function run(fn: () => Promise<void>, orderId: number, ok: string): Promise<DeliveryOverrideResult> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof DeliveryOverrideError) return { ok: false, message: `Not saved: ${e.message}` };
    console.error("delivery override failed", e);
    return { ok: false, message: "Not saved: something went wrong. Nothing changed." };
  }
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true, message: ok };
}
