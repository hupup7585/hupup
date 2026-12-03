"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan WF-4.4-3 (Dec 3, 2026): the order page's Event Details box (Owner and Secretary, while eventDetailsOn is on). */
export async function saveEventDetailsAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const lib = await import("@/lib/event-details");
  const back = (m: string) => redirect(`${orderPath(id)}?${msgQuery(m)}#event-details`);
  if (!lib.eventDetailsOn((await getSettings()) as unknown as Record<string, unknown>)) back("Event details are turned off in Settings.");
  let message = "Event details saved.";
  try {
    // record: saveEventDetails writes the auditLog row "order.event_details" (old and new details)
    if (!(await lib.saveEventDetails(id, lib.parseEventDetails(fd), me.userId ?? null))) message = "No changes.";
  } catch (e) {
    if (!(e instanceof lib.EventDetailsError)) throw e;
    message = `Not saved: ${e.message}`;
  }
  revalidatePath(orderPath(id));
  back(message);
}
