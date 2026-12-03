"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { orderPath } from "@/lib/order-path";

/** New plan WF-4.2-8: staff confirmed the caller is the customer; the order then opens in full for this call. */
export async function confirmIdentityAction(form: FormData) {
  const staff = await requireAdmin();
  const orderId = Number(form.get("orderId"));
  const { callFromLink, confirmIdentity } = await import("@/lib/identity-check");
  const call = callFromLink(form.get("call"));
  if (!isDbId(orderId) || !call) redirect("/admin/calls");
  // Audit (Dec 3, 2026): only while the Owner's switch is on, and only for a real call and order
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (st.identityCheckOn !== true || !(await confirmIdentity(orderId, call, staff.userId ?? null))) redirect(orderPath(orderId));
  redirect(`${orderPath(orderId)}?call=${encodeURIComponent(call)}`);
}
