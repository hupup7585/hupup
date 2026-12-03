"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { isDbId } from "@/lib/db-id";
import { ORDER_NUMBER_OFFSET } from "@/lib/order-number-settings";

/** Deep check A-18: the Weather Day page's buttons. Off unless the Owner turned Weather day tools on. */
async function gate() {
  const staff = await requireAdmin();
  const st = (await getSettings()) as never;
  const w = await import("@/lib/weather-day");
  return { staff, st, w, on: w.weatherOn(st) };
}
const back = (day: string, m: string) => {
  revalidatePath("/admin/calendar/weather");
  redirect(`/admin/calendar/weather?d=${encodeURIComponent(day)}&${msgQuery(m)}`);
};
// staff type the order number they see (e.g. 11001); stored by the order's id
const orderIdOf = (v: string) => {
  const n = Number(v.replace(/\D/g, ""));
  return n > ORDER_NUMBER_OFFSET && n < 1e9 ? n - ORDER_NUMBER_OFFSET : null;
};
const who = (s: { userId?: number | null; name?: string | null; role: string }) => ({ userId: s.userId ?? null, name: s.name ?? (s.role === "owner" ? "Owner" : "Staff") });

export async function weatherMoveAction(fd: FormData) {
  const { staff, w, on } = await gate();
  const day = String(fd.get("day") ?? "");
  if (!on) return back(day, "Weather day tools are off in All Settings.");
  const orderId = Number(fd.get("orderId"));
  if (!isDbId(orderId)) return back(day, "Order not found.");
  const r = await w.moveForWeather(orderId, String(fd.get("newDay") ?? ""), who(staff));
  back(day, r.message);
}

export async function weatherCreditAction(fd: FormData) {
  const { staff, st, w, on } = await gate();
  const day = String(fd.get("day") ?? "");
  if (!on || !w.creditOn(st)) return back(day, "Store credit is off in All Settings.");
  if (staff.role !== "owner") return back(day, "Only the Owner can give store credit.");
  const orderId = Number(fd.get("orderId"));
  if (!isDbId(orderId)) return back(day, "Order not found.");
  const r = await w.giveCredit(orderId, String(fd.get("amount") ?? ""), who(staff));
  back(day, r.message);
}

export async function weatherMessageAction(fd: FormData) {
  const { staff, st, w, on } = await gate();
  const day = String(fd.get("day") ?? "");
  if (!on) return back(day, "Weather day tools are off in All Settings.");
  const orderId = Number(fd.get("orderId"));
  if (!isDbId(orderId)) return back(day, "Order not found.");
  const r = await w.weatherMessage(orderId, st, staff.userId ?? null);
  back(day, r.message);
}

export async function useCreditAction(fd: FormData) {
  const staff = await requireAdmin();
  const st = (await getSettings()) as never;
  const w = await import("@/lib/weather-day");
  const customerId = Number(fd.get("customerId"));
  if (!isDbId(customerId)) redirect("/admin/customers");
  const m = !w.creditOn(st) ? "Store credit is off in All Settings." : (await w.useCredit(customerId, String(fd.get("amount") ?? ""), orderIdOf(String(fd.get("orderNumber") ?? "")), { userId: staff.userId ?? null })).message;
  revalidatePath(`/admin/customers/${customerId}`);
  redirect(`/admin/customers/${customerId}?${msgQuery(m)}`);
}
