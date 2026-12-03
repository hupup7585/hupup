"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";

export type DiscountResult = { ok: boolean; message: string };

/**
 * Order discounts (Abraham, Dec 2, 2026, URGENT): add or remove a discount on an order. The Owner always; the
 * Secretary only while the Owner's switch "Secretary can add discounts" is on (default Off), up to the Secretary's
 * maximum; Delivery never. Nothing is charged, refunded or voided here.
 */
async function gate(orderId: number, cents?: number) {
  const staff = await requireAdmin();
  if (!isDbId(orderId)) return { staff, no: "Order not found." };
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const no = await (await import("@/lib/order-discounts")).discountRefusal(staff, st, cents);
  return { staff, no, st };
}

export async function addDiscountAction(orderId: number, input: { type: string; value: string; lineId: string; afterDelivery: boolean; reason: string; coupon?: string }): Promise<DiscountResult> {
  if (!isDbId(orderId)) return { ok: false, message: "Order not found." };
  const { staff, no, st } = await gate(orderId);
  if (no) return { ok: false, message: no };
  try {
    const d = await import("@/lib/order-discounts");
    const { parseMoneyToCents } = await import("@/lib/money");
    const max = staff.role === "owner" ? null : parseMoneyToCents(String(st?.officeDiscountMax ?? "").replace(/[$,\s]/g, "")) || null;
    const fieldTrack = await (await import("@/lib/order-field-history")).trackOrderFields(orderId, { by: staff.userId ?? null, via: "admin" }); // WF-12: the new total
    const r = await d.addDiscount(orderId, { type: input.type, value: input.value, lineId: input.lineId, afterDelivery: input.afterDelivery, reason: input.reason, coupon: String(input.coupon ?? "").slice(0, 40) }, staff.userId ?? null, { maxCents: max });
    await fieldTrack?.done();
    revalidatePath(`/admin/orders/${orderId}`);
    return { ok: true, message: `Discount of $${(r.cents / 100).toFixed(2)} added. The total and sales tax are updated; the payment link asks for the new balance.` };
  } catch (e) {
    const { DiscountError } = await import("@/lib/order-discounts");
    if (!(e instanceof DiscountError)) console.error("add discount failed", e);
    return { ok: false, message: e instanceof DiscountError ? e.message : "Not saved. Something went wrong; nothing was changed. Please try again." };
  }
}

export async function removeDiscountAction(orderId: number, discountId: number): Promise<DiscountResult> {
  if (!isDbId(orderId) || !isDbId(discountId)) return { ok: false, message: "That discount is not on this order." };
  const { staff, no } = await gate(orderId);
  if (no) return { ok: false, message: no };
  try {
    const fieldTrack = await (await import("@/lib/order-field-history")).trackOrderFields(orderId, { by: staff.userId ?? null, via: "admin" }); // WF-12: the new total
    await (await import("@/lib/order-discounts")).removeDiscount(orderId, discountId, staff.userId ?? null);
    await fieldTrack?.done();
    revalidatePath(`/admin/orders/${orderId}`);
    return { ok: true, message: "Discount removed. The total and sales tax are updated." };
  } catch (e) {
    const { DiscountError } = await import("@/lib/order-discounts");
    if (!(e instanceof DiscountError)) console.error("remove discount failed", e);
    return { ok: false, message: e instanceof DiscountError ? e.message : "Not saved. Something went wrong; nothing was changed. Please try again." };
  }
}
