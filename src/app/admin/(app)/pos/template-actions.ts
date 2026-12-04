"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";
import { db, schema } from "@/lib/db";

/** New plan A294: order templates (switch orderTemplatesOn). Owner and Secretary. */
export async function saveTemplateFromOrderAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/order-copy");
  const back = (m: string) => redirect(`${orderPath(id)}?${msgQuery(m, "dup")}#duplicate-order`);
  if (!lib.orderTemplatesOn((await getSettings()) as unknown as Record<string, unknown>)) back("This is turned off in Settings.");
  const lines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
  const items: Record<string, number> = {};
  for (const l of lines) items[l.productId] = (items[l.productId] ?? 0) + l.qty;
  let message = "Saved as a template. It is on New Booking.";
  try {
    // record: saveTemplate writes the auditLog row "order_template.save"
    await lib.saveTemplate(String(fd.get("name") ?? ""), items, "", me.userId ?? null);
  } catch (e) {
    if (!(e instanceof lib.TemplateError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  back(message);
}

export async function removeTemplateAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("id"));
  if (!isDbId(id)) redirect("/admin/pos");
  const lib = await import("@/lib/order-copy");
  if (!lib.orderTemplatesOn((await getSettings()) as unknown as Record<string, unknown>)) redirect(`/admin/pos?${msgQuery("This is turned off in Settings.", "err")}`);
  // record: removeTemplate writes the auditLog row "order_template.remove" (taken off the list, never deleted)
  const done = await lib.removeTemplate(id, me.userId ?? null);
  revalidatePath("/admin/pos");
  redirect(`/admin/pos?${msgQuery(done ? "Template taken off the list." : "That template was already off the list.", "ok")}`);
}
