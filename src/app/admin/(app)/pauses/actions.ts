"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { orderIdFromNumber } from "@/lib/order-number";
import { setPaused } from "@/lib/automation-pause";

/** CR-B151: put one order (by order number) or one customer (by customer number) on the pause list, or take it off. */
export async function pauseAction(form: FormData) {
  const s = await requireOwner("/admin/pauses");
  if (s.role !== "owner") redirect("/admin/pauses?err=owner");
  const kind = form.get("kind") === "customer" ? "customer" : "order";
  const raw = String(form.get("n") ?? "").trim();
  if (!/^\d{1,9}$/.test(raw)) redirect("/admin/pauses?err=number");
  const id = kind === "order" ? orderIdFromNumber(Number(raw)) : Number(raw);
  const t = kind === "order" ? schema.orders : schema.customers;
  const [row] = id > 0 ? await db.select({ id: t.id }).from(t).where(eq(t.id, id)) : [];
  if (!row) redirect("/admin/pauses?err=number");
  await setPaused(kind, row.id, form.get("on") === "1", { userId: s.userId });
  redirect("/admin/pauses?ok=1");
}
