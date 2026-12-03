import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";

/**
 * New plan CR-16-1 + CR-16-6 (Complete spec p.15; approved by Abraham Dec 3, 2026, 1:39 PM ET): the Dashboard's Today
 * card. Deliveries and pickups today with how many are done, who drives today, and stops today or tomorrow that have no
 * driver yet. Read only. Off until the Owner ticks it in Cards Shown (OPT_IN_CARDS.todayOps).
 */
export type TodayOps = {
  deliveries: { total: number; done: number };
  pickups: { total: number; done: number };
  drivers: string[];
  noDriver: { orderId: number; stop: "delivery" | "pickup"; day: string }[];
};

const HOLDS = ["CONFIRMED", "DELIVERED", "PENDING_PAYMENT", "NEEDS_ATTENTION", "PICKED_UP"];

export async function todayOps(today: string): Promise<TodayOps> {
  const { staffDeliveryDay } = await import("@/lib/mutze-night");
  const cutoff = (await (await import("@/lib/settings")).getSettings()).mutzeNightCutoff;
  const next = addDays(today, 1);
  const after = addDays(today, 2);
  const list = (
    await db.execute(sql`
      SELECT o.id, o.event_date::text AS event_date, o.delivery_time, o.pickup_date::text AS pickup_date, o.status,
             o.delivery_driver_id AS dd, o.pickup_driver_id AS pd, du.name AS dname, pu.name AS pname
      FROM orders o
      LEFT JOIN admin_users du ON du.id = o.delivery_driver_id
      LEFT JOIN admin_users pu ON pu.id = o.pickup_driver_id
      WHERE o.status IN (${sql.join(HOLDS.map((s) => sql`${s}`), sql`, `)})
        AND (o.status <> 'PENDING_PAYMENT' OR o.paid_cents > 0)
        AND (o.event_date BETWEEN ${today}::date AND ${after}::date OR o.pickup_date BETWEEN ${today}::date AND ${next}::date)`)
  ).rows as { id: number; event_date: string; delivery_time: string | null; pickup_date: string; status: string; dd: number | null; pd: number | null; dname: string | null; pname: string | null }[];
  const out: TodayOps = { deliveries: { total: 0, done: 0 }, pickups: { total: 0, done: 0 }, drivers: [], noDriver: [] };
  const drivers = new Set<string>();
  for (const o of list) {
    const dDay = staffDeliveryDay(o.event_date, o.delivery_time, cutoff);
    const delivered = o.status === "DELIVERED" || o.status === "PICKED_UP";
    if (dDay === today) {
      out.deliveries.total++;
      if (delivered) out.deliveries.done++;
      if (o.dname) drivers.add(o.dname);
    }
    if (o.pickup_date === today) {
      out.pickups.total++;
      if (o.status === "PICKED_UP") out.pickups.done++;
      if (o.pname) drivers.add(o.pname);
    }
    if ((dDay === today || dDay === next) && !delivered && !o.dd) out.noDriver.push({ orderId: Number(o.id), stop: "delivery", day: dDay });
    if ((o.pickup_date === today || o.pickup_date === next) && o.status !== "PICKED_UP" && !o.pd) out.noDriver.push({ orderId: Number(o.id), stop: "pickup", day: o.pickup_date });
  }
  out.drivers = [...drivers].sort();
  out.noDriver.sort((a, b) => a.day.localeCompare(b.day) || a.orderId - b.orderId);
  return out;
}
