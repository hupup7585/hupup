"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { orderPath } from "@/lib/order-path";
import { msgQuery } from "@/lib/url-message";

/** Send Payment Reminder (Complete Rental System #78): Owner and Secretary. An email only; nothing is ever charged. */
export async function sendPaymentReminderAction(orderId: number) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  const { sendPaymentReminderNow } = await import("@/lib/payment-reminders");
  const r = await sendPaymentReminderNow(orderId, s.userId ?? null);
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(r.message, "reminder")}`);
}

/** Turn Off Payment Reminders for this order (or on again): Owner and Secretary, logged; nothing else changes. */
export async function setPaymentRemindersOffAction(orderId: number, off: boolean) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  const { setOrderRemindersOff } = await import("@/lib/payment-reminders");
  await setOrderRemindersOff(orderId, off, s.userId ?? null);
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(off ? "Payment reminders are off for this order." : "Payment reminders are on again for this order.", "reminder")}`);
}
