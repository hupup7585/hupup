"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/** New plan CR-20-2 (messagePauseOn, Off): pause or resume an order's automatic messages (Owner and Secretary). */
export async function setMessagePauseAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId"));
  if (!isDbId(id)) redirect("/admin/orders");
  const MP = await import("@/lib/message-pause");
  const back = (m: string) => redirect(`${orderPath(id)}?${msgQuery(m)}#message-pause`);
  if (!MP.messagePauseOn((await getSettings()) as unknown as Record<string, unknown>)) back("Pausing automatic messages is turned off in Settings.");
  const pause = fd.get("pause") === "1";
  // record: setPaused writes the auditLog row "order.messages_paused" or "order.messages_resumed"
  const changed = await MP.setPaused(id, pause, me.userId ?? null);
  revalidatePath(orderPath(id));
  back(!changed ? "No changes." : pause ? "Automatic messages paused for this order." : "Automatic messages back on for this order.");
}
