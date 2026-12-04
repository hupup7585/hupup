"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { HandPriceError, parseHandAmount, setHandPrice } from "@/lib/hand-price";

export type HandPriceResult = { ok: boolean; message: string };

/** New plan item 58: the Owner sets the rentals amount by hand, with a reason. Never charges or refunds. */
export async function setHandPriceAction(orderId: number, amount: string, reason: string): Promise<HandPriceResult> {
  const s = await requireOwner("/admin/orders/x");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can set a price by hand." };
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  // Main proof 3 (priceFormulaOn, Off = a plain amount only): a short sum such as 3 * 85 - 10% is worked out
  const typed = (await import("@/lib/price-formula")).formulaToAmount((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>, String(amount ?? ""));
  const cents = parseHandAmount(typed);
  if (cents === null) return { ok: false, message: "Write the amount in dollars and cents (for example: 150.00)." };
  return run(() => setHandPrice(orderId, cents, String(reason ?? ""), { userId: s.userId, name: s.name }), orderId, "Saved. The rentals amount is set by hand; delivery and sales tax are added as usual. Nothing was charged.");
}

/** Back to the usual price (the items and offers, as before). */
export async function clearHandPriceAction(orderId: number): Promise<HandPriceResult> {
  const s = await requireOwner("/admin/orders/x");
  if (s.role !== "owner") return { ok: false, message: "Only the Owner can change a price set by hand." };
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  return run(() => setHandPrice(orderId, null, "", { userId: s.userId, name: s.name }), orderId, "Back to the usual price.");
}

async function run(fn: () => Promise<void>, orderId: number, ok: string): Promise<HandPriceResult> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof HandPriceError) return { ok: false, message: `Not saved: ${e.message}` };
    console.error("hand price failed", e);
    return { ok: false, message: "Not saved: something went wrong. Nothing changed." };
  }
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true, message: ok };
}
