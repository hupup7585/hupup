"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan CR-A-315 (Dec 3, 2026): the order page's Note for the Customer box (Owner and Secretary, while customerNoteOn is on). */
export async function saveCustomerNoteAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/customer-note");
  const back = (m: string) => redirect(`${orderPath(id)}?${msgQuery(m)}#customer-note`);
  if (!lib.customerNoteOn((await getSettings()) as unknown as Record<string, unknown>)) back("The note for the customer is turned off in Settings.");
  let message = "Note for the customer saved.";
  try {
    // record: saveCustomerNote writes the auditLog row "order.customer_note" (old and new text)
    if (!(await lib.saveCustomerNote(id, lib.checkCustomerNote(fd.get("customerNote")), me.userId ?? null))) message = "No changes.";
  } catch (e) {
    if (!(e instanceof lib.CustomerNoteError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(orderPath(id));
  back(message);
}
