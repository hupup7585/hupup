"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { isValidISO } from "@/lib/dates";
import { msgQuery } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";

/**
 * Repeat Orders (recurringOrdersOn, Off = refused): staff only (Owner or Secretary). Every repeat date gets New Booking's
 * day rules; the message says what was held and what was skipped and why. record: repeatOrder writes auditLog
 * "order.repeated".
 */
export async function repeatOrderAction(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const id = Number(fd.get("orderId") || 0);
  if (!isDbId(id)) redirect("/admin/orders");
  const back = (m: string): never => redirect(`${orderPath(id)}?${msgQuery(m, "ro")}`);
  const { repeatDates, repeatOrder, MAX_REPEATS } = await import("@/lib/recurring-orders");
  const every = String(fd.get("every") ?? "");
  let dates: string[];
  if (every === "week" || every === "month") {
    const from = String(fd.get("from") ?? "");
    const count = Number(fd.get("count") || 0);
    if (!isValidISO(from)) back("Pick the date to count from.");
    if (!Number.isInteger(count) || count < 1 || count > MAX_REPEATS) back(`Pick 1 to ${MAX_REPEATS} repeats.`);
    dates = repeatDates(from, every, count);
  } else dates = String(fd.get("dates") ?? "").split(/[\s,]+/).filter(Boolean);
  const hours = Number(fd.get("holdHours") || 48);
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) back("The hold must be 1 to 720 hours.");
  const r = await repeatOrder(id, dates, new Date(Date.now() + hours * 3_600_000), me.userId ?? null);
  revalidatePath(orderPath(id));
  back(r.message);
}
