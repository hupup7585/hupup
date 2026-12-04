"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** Main proof 4, A257: the order page's Buffer Days box (Owner and Secretary, while orderBufferDaysOn is on). */
export async function saveOrderBufferDaysAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/order-buffers");
  let message = "Buffer days saved.";
  try {
    // record: setOrderBufferDays writes the auditLog row "order.buffer_days" (old and new days)
    const r = await lib.setOrderBufferDays(id, fd.get("before"), fd.get("after"), { userId: me.userId ?? null, role: me.role });
    if (!r.before && !r.after) message = "Buffer days taken off this order.";
  } catch (e) {
    if (!(e instanceof lib.OrderBufferError)) throw e;
    message = e.message;
  }
  revalidatePath(orderPath(id));
  redirect(`${orderPath(id)}?${msgQuery(message)}#buffer-days`);
}
