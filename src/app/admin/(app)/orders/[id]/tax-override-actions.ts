"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { clearTaxOverride, parseTaxAmount, setTaxOverride } from "@/lib/tax-override";

export type TaxOverrideResult = { ok: boolean; message: string };

/**
 * New plan WF-37: set an order's sales tax by hand (an amount, or no sales tax), with a reason. Never charges or refunds.
 * requireAdmin sends a Delivery login away; setTaxOverride refuses it as well, and checks the switch and the tick.
 */
export async function setTaxOverrideAction(orderId: number, amount: string, noTax: boolean, reason: string): Promise<TaxOverrideResult> {
  const s = await requireAdmin();
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  const cents = noTax ? 0 : parseTaxAmount(String(amount ?? ""));
  if (cents === null) return { ok: false, message: "Not saved. Write the sales tax in dollars and cents (for example: 12.50)." };
  // setTaxOverride writes the auditLog (before and after, who, the reason) and the order's Status History itself
  const r = await setTaxOverride(orderId, { cents, noTax: Boolean(noTax) }, String(reason ?? ""), { userId: s.userId ?? null, role: s.role, name: s.name });
  if (r.ok) revalidatePath(`/admin/orders/${orderId}`);
  return r;
}

/** Back to the usual sales tax (worked out again as usual). Logged. */
export async function clearTaxOverrideAction(orderId: number, reason = ""): Promise<TaxOverrideResult> {
  const s = await requireAdmin();
  if (!Number.isInteger(orderId) || orderId < 1) return { ok: false, message: "Order not found." };
  const r = await clearTaxOverride(orderId, { userId: s.userId ?? null, role: s.role, name: s.name }, String(reason ?? ""));
  if (r.ok) revalidatePath(`/admin/orders/${orderId}`);
  return r;
}
