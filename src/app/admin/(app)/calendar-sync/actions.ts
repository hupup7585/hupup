"use server";

import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

/** A788: leave one order out of the Google Calendar sync, or put it back (Owner only). */
export async function calendarExcludeAction(form: FormData) {
  const s = await requireOwner("/admin/calendar-sync");
  if (s.role !== "owner") redirect("/admin/calendar-sync?err=owner");
  const raw = String(form.get("order") ?? "").trim().replace(/^#/, "");
  const { orderIdFromNumber } = await import("@/lib/order-number");
  const id = /^\d{1,9}$/.test(raw) ? orderIdFromNumber(Number(raw)) : 0;
  if (id < 1) redirect("/admin/calendar-sync?err=order");
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, id));
  if (!o) redirect("/admin/calendar-sync?err=order");
  await (await import("@/lib/google-calendar")).setExcluded(o.id, form.get("exclude") === "1", { userId: s.userId });
  redirect("/admin/calendar-sync?ok=1");
}
