"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { orderPath } from "@/lib/order-path";
import { msgQuery } from "@/lib/url-message";

/** Send Payment Reminder (Complete Rental System #78): Owner and Secretary. An email only; nothing is ever charged. */
export async function sendPaymentReminderAction(orderId: number) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  const { sendPaymentReminderNow } = await import("@/lib/payment-reminders");
  // recorded: sendPaymentReminderNow writes the auditLog row (order.payment_reminder) with who, when and to whom
  const r = await sendPaymentReminderNow(orderId, s.userId ?? null);
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(r.message, "reminder")}`);
}

/** Turn Off Payment Reminders for this order (or on again): Owner and Secretary, logged; nothing else changes. */
export async function setPaymentRemindersOffAction(orderId: number, off: boolean) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  const { setOrderRemindersOff } = await import("@/lib/payment-reminders");
  // recorded: setOrderRemindersOff writes the auditLog row (order.payment_reminders_off) with before and after
  await setOrderRemindersOff(orderId, off, s.userId ?? null);
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(off ? "Payment reminders are off for this order." : "Payment reminders are on again for this order.", "reminder")}`);
}

/** Payment Plan (NEW PLAN Phase 1, Off to start): the Owner saves or removes an order's plan. Never charges. */
export async function savePaymentPlanAction(orderId: number, formData: FormData) {
  if (!isDbId(orderId)) return;
  const s = await requireOwner("/admin/orders/x");
  const { getSettings } = await import("@/lib/settings");
  const { savePlan } = await import("@/lib/payment-plan");
  const r = await savePlan(orderId, String(formData.get("plan") ?? ""), { userId: s.userId ?? null, role: s.role }, (await getSettings()) as unknown as Record<string, unknown>);
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(r.message, "plan")}`);
}

/** WF-166 / CR-B94 (Off to start): email the customer the rental agreement link (and the signed copy, if accepted). */
export async function sendContractEmailAction(orderId: number) {
  if (!isDbId(orderId)) return;
  const s = await requireStaff(["owner", "secretary"]);
  // recorded: sendContractEmail writes the auditLog row (order.contract_email) with who, when, to whom and whether it went
  const r = await (await import("@/lib/contract-email")).sendContractEmail(orderId, { userId: s.userId ?? null });
  revalidatePath(orderPath(orderId));
  redirect(`${orderPath(orderId)}?${msgQuery(r.message, "contract")}`);
}
