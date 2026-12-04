"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** A313: choose the order's sales rep (Owner and Secretary). Refused while salesRepsOn is Off. */
export async function setSalesRepAction(fd: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  const orderId = Number(fd.get("orderId") || 0);
  if (!isDbId(orderId)) redirect("/admin/orders");
  const L = await import("@/lib/sales-reps");
  const back = `${orderPath(orderId)}?`;
  if (!L.salesRepsOn((await getSettings()) as unknown as Record<string, unknown>)) redirect(`${back}${msgQuery("Sales reps are turned off in Settings.", "sr")}#sales-rep`);
  const raw = Number(fd.get("repId") || 0);
  let text = "Sales rep saved.";
  try {
    // record: setRep writes staff_entries "sales_rep" and auditLog "order.sales_rep"
    const changed = await L.setRep(orderId, isDbId(raw) ? raw : null, { userId: s.userId ?? null, role: s.role });
    if (!changed) text = "No change.";
  } catch (e) {
    if (!(e instanceof L.SalesRepError)) throw e;
    text = `Not saved: ${e.message}`;
  }
  revalidatePath(orderPath(orderId));
  revalidatePath("/admin/sales-reps");
  redirect(`${back}${msgQuery(text, "sr")}#sales-rep`);
}
