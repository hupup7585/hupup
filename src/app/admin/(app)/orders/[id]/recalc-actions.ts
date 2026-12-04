"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";
import { formatMoney } from "@/lib/money";

/** Main proof 4, A328: Recalculate Totals on the order page (Owner only, while recalcTotalsOn is on). */
export async function recalcTotalsAction(fd: FormData) {
  const me = await requireStaff(["owner"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/order-recalc");
  let message: string;
  try {
    // record: recalcOrderTotals writes the auditLog row "order.recalculated" (old and new totals)
    const r = await lib.recalcOrderTotals(id, { userId: me.userId ?? null, role: me.role });
    const b = r.before.totalCents ?? 0;
    const a = r.after.totalCents ?? 0;
    message = a === b ? `Recalculated. The total is the same (${formatMoney(a, { cents: true })}).` : `Recalculated. Total ${formatMoney(b, { cents: true })} is now ${formatMoney(a, { cents: true })}. Nothing was charged.`;
  } catch (e) {
    if (!(e instanceof lib.RecalcError)) throw e;
    message = e.message;
  }
  revalidatePath(orderPath(id));
  redirect(`${orderPath(id)}?${msgQuery(message)}#recalc-totals`);
}
