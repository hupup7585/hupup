"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { assignDriver } from "@/lib/drivers";
import { orderPath } from "@/lib/order-path";
import { msgQuery } from "@/lib/url-message";

/**
 * Owner and Secretary: set the delivery and pickup drivers of an order (blank = not assigned). Deep check 0600 M24
 * (Nov 27, 2026): a stop whose choice was not changed is left alone (a driver who was since deactivated is no longer
 * removed silently), and a refused choice comes back as a plain message on the order page instead of an error page.
 */
export async function assignDriversAction(orderId: number, form: FormData) {
  const s = await requireStaff(["owner", "secretary"]);
  // deep audit (Dec 1, 2026): a crafted order id never reaches the database (Z24)
  if (!(await import("@/lib/db-id")).isDbId(orderId)) redirect("/admin/orders");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const problems: string[] = [];
  for (const stop of ["delivery", "pickup"] as const) {
    const v = String(form.get(stop) ?? "");
    const current = stop === "delivery" ? o?.deliveryDriverId : o?.pickupDriverId;
    if (v === String(current ?? "")) continue;
    // Re-check Nov 28: a changed or broken value from the page is a plain message, never a database error
    const { isDbId } = await import("@/lib/db-id");
    if (v && !isDbId(Number(v))) {
      problems.push(`${stop === "delivery" ? "Delivery" : "Pickup"} driver not saved: choose a driver from the list.`);
      continue;
    }
    try {
      await assignDriver(orderId, stop, v ? Number(v) : null, s.userId);
      // Deep check A-31: a note (not a block) when the Owner's staff schedules say this person is off that day
      if (v && o) {
        const sch = await import("@/lib/staff-schedules");
        const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
        const day = stop === "delivery" ? o.eventDate : o.pickupDate;
        if (sch.schedulesOn(st) && day) {
          const [u] = await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, Number(v))).limit(1);
          if (u && !sch.worksOn(sch.parseSchedules(st.staffSchedules), u.name, day)) problems.push(`Saved, but ${u.name} is off on ${day} by the staff schedule.`);
        }
      }
    } catch (e) {
      problems.push(`${stop === "delivery" ? "Delivery" : "Pickup"} driver not saved: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  revalidatePath(orderPath(orderId));
  revalidatePath("/admin/deliveries");
  redirect(`${orderPath(orderId)}?${msgQuery(problems.length ? problems.join(" ") : "Drivers saved.", "drivers")}`);
}
