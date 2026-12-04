import { and, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, calendar and reports). Each part behind its own switch,
 * all Off (Off = the Calendar, Dashboard and Reports exactly as today). Read only: nothing here changes an order,
 * money or a customer, and nothing is sent.
 * - A369 calendarRevenueOn: the day's booked sales under each Calendar day (only people who may see money)
 * - A370 calendarJobsOn: a coloured line per day: deliveries, returns, one-day and multi-day rentals
 * - A371 calendarHoverParts: which parts the Calendar hover shows (empty = as today)
 * - A372 calendarConflictsOn: a dark "Over by N" mark where more units are out than owned
 * - A367 parkEventsOn + parkPlaces: a Park mark on Calendar deliveries whose address names a listed park
 * - A378 dashboardRolePresetsOn + dashboardRolePresets: a ready Cards Shown per role (someone's own layout wins)
 * - A380 chartShareOn: Download Chart buttons on the Dashboard charts (a file to send on)
 * - ED-28 deliveryReportOn: a delivery report on Reports, from the driver step records
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const calendarRevenueOn = (st: St) => on(st, "calendarRevenueOn");
export const calendarJobsOn = (st: St) => on(st, "calendarJobsOn");
export const calendarConflictsOn = (st: St) => on(st, "calendarConflictsOn");
export const parkEventsOn = (st: St) => on(st, "parkEventsOn");
export const dashboardRolePresetsOn = (st: St) => on(st, "dashboardRolePresetsOn");
export const chartShareOn = (st: St) => on(st, "chartShareOn");
export const deliveryReportOn = (st: St) => on(st, "deliveryReportOn");

const BOOKED = ["CONFIRMED", "DELIVERED", "PICKED_UP"] as ("CONFIRMED" | "DELIVERED" | "PICKED_UP")[];
const lines = (v: unknown) => String(v ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

/** A369: booked sales (before delivery fees and extras, like the Dashboard chart) by event day. */
export async function dailyRevenue(from: string, to: string): Promise<Map<string, number>> {
  const r = await db
    .select({ d: schema.orders.eventDate, cents: sql<number>`SUM(${schema.orders.subtotalCents})::int` })
    .from(schema.orders)
    .where(and(inArray(schema.orders.status, BOOKED), gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to)))
    .groupBy(schema.orders.eventDate);
  return new Map(r.map((x) => [String(x.d), Number(x.cents) || 0]));
}

/** A370: per day, how many deliveries and returns, and of the deliveries how many are one-day or multi-day rentals. */
export type DayJobs = { deliveries: number; returns: number; single: number; multi: number };
export async function jobsByDay(from: string, to: string): Promise<Map<string, DayJobs>> {
  const r = await db
    .select({ e: schema.orders.eventDate, p: schema.orders.pickupDate })
    .from(schema.orders)
    .where(and(inArray(schema.orders.status, BOOKED), or(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to)), and(gte(schema.orders.pickupDate, from), lte(schema.orders.pickupDate, to)))));
  const out = new Map<string, DayJobs>();
  const get = (d: string) => out.get(d) ?? (out.set(d, { deliveries: 0, returns: 0, single: 0, multi: 0 }), out.get(d)!);
  for (const o of r) {
    const e = String(o.e), p = String(o.p);
    if (e >= from && e <= to) {
      const j = get(e);
      j.deliveries++;
      const days = Math.round((Date.parse(`${p}T12:00:00Z`) - Date.parse(`${e}T12:00:00Z`)) / 86400000);
      if (days > 1) j.multi++;
      else j.single++;
    }
    if (p >= from && p <= to) get(p).returns++;
  }
  return out;
}
export const JOB_COLORS = { deliveries: "bg-[#DCEBFF] text-[#1D4E89]", returns: "bg-[#FFF4D6] text-[#A87800]", single: "bg-[#E3F8EF] text-[#13895C]", multi: "bg-[#EFE3FF] text-[#6B3FA0]" } as const;

/** A371: the parts of the Calendar hover, in the Owner's order. Empty or unknown = today's full sentence. */
export const HOVER_PARTS = ["delivering", "pickup", "out", "free", "bookable"] as const;
export type HoverPart = (typeof HOVER_PARTS)[number];
export const hoverParts = (st: St): HoverPart[] => lines(st?.calendarHoverParts).map((s) => s.toLowerCase()).filter((s): s is HoverPart => (HOVER_PARTS as readonly string[]).includes(s));
export function hoverText(name: string, day: string, parts: HoverPart[], n: { event: number; pickup: number; between: number; free: number; bookable: number }): string {
  const words: Record<HoverPart, string> = { delivering: `${n.event} delivering`, pickup: `${n.pickup} being picked up`, out: `${n.between} still out`, free: `${n.free} free`, bookable: `${n.bookable} can be booked` };
  return `${name} on ${day}: ${parts.map((p) => words[p]).join(", ")}.`;
}

/** A372: how many more units are out than owned that day (0 = no conflict). The pickup day frees the unit, as today. */
export const overBy = (owned: number, u: { event: number; between?: number }) => Math.max(0, u.event + (u.between ?? 0) - owned);

/** A367: does this delivery address name a park on the Owner's list? Returns the park name or null. */
export function parkOf(address: string | null | undefined, st: St): string | null {
  const a = String(address ?? "").toLowerCase();
  if (!a) return null;
  return lines(st?.parkPlaces).find((p) => a.includes(p.toLowerCase())) ?? null;
}

/** A378: "role: card, card" lines. Returns the Cards Shown for this role, or null (no preset). */
export function presetFor(st: St, role: string, cardKeys: string[], optKeys: string[]): { off: string; optIn: string } | null {
  if (!dashboardRolePresetsOn(st)) return null;
  for (const l of lines(st?.dashboardRolePresets)) {
    const m = l.match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (!m || m[1].toLowerCase() !== role.toLowerCase()) continue;
    const want = new Set(m[2].split(",").map((s) => s.trim()).filter(Boolean));
    return { off: cardKeys.filter((k) => !want.has(k)).join("\n"), optIn: optKeys.filter((k) => want.has(k)).join("\n") };
  }
  return null;
}

/** ED-28: the delivery report for a date range, from the driver step records (delivery_events). */
export type DeliveryReport = {
  deliveries: { done: number; onTime: number; late: number; notDone: number };
  pickups: { done: number; onTime: number; late: number; notDone: number };
  problems: { orderId: number; note: string | null; at: Date }[];
  perPerson: { userId: number | null; name: string; deliveries: number; pickups: number }[];
  perDriverAssigned: { userId: number; name: string; stops: number }[];
};
const etDay = (d: Date) => todayISO(d);
export async function deliveryReport(from: string, to: string): Promise<DeliveryReport> {
  const orders = await db
    .select({ id: schema.orders.id, e: schema.orders.eventDate, p: schema.orders.pickupDate, dd: schema.orders.deliveryDriverId, pd: schema.orders.pickupDriverId, status: schema.orders.status })
    .from(schema.orders)
    .where(and(inArray(schema.orders.status, BOOKED), or(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to)), and(gte(schema.orders.pickupDate, from), lte(schema.orders.pickupDate, to)))));
  const ids = orders.map((o) => o.id);
  const ev = ids.length ? await db.select().from(schema.deliveryEvents).where(inArray(schema.deliveryEvents.orderId, ids)) : [];
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const first = (orderId: number, stage: string) => ev.filter((e) => e.orderId === orderId && e.stage === stage).sort((a, b) => +a.at - +b.at)[0];
  const today = todayISO();
  const rep: DeliveryReport = { deliveries: { done: 0, onTime: 0, late: 0, notDone: 0 }, pickups: { done: 0, onTime: 0, late: 0, notDone: 0 }, problems: [], perPerson: [], perDriverAssigned: [] };
  const person = new Map<number | null, { deliveries: number; pickups: number }>();
  const assigned = new Map<number, number>();
  for (const o of orders) {
    const e = String(o.e), p = String(o.p);
    if (e >= from && e <= to) {
      const d = first(o.id, "delivered");
      if (d) {
        rep.deliveries.done++;
        if (etDay(d.at) <= e) rep.deliveries.onTime++;
        else rep.deliveries.late++;
        const x = person.get(d.userId) ?? { deliveries: 0, pickups: 0 };
        x.deliveries++;
        person.set(d.userId, x);
      } else if (e < today) rep.deliveries.notDone++;
      if (o.dd) assigned.set(o.dd, (assigned.get(o.dd) ?? 0) + 1);
    }
    if (p >= from && p <= to) {
      const d = first(o.id, "picked_up");
      if (d) {
        rep.pickups.done++;
        if (etDay(d.at) <= p) rep.pickups.onTime++;
        else rep.pickups.late++;
        const x = person.get(d.userId) ?? { deliveries: 0, pickups: 0 };
        x.pickups++;
        person.set(d.userId, x);
      } else if (p < today) rep.pickups.notDone++;
      if (o.pd) assigned.set(o.pd, (assigned.get(o.pd) ?? 0) + 1);
    }
  }
  rep.problems = ev.filter((e) => e.stage === "problem").sort((a, b) => +b.at - +a.at).map((e) => ({ orderId: e.orderId, note: e.note, at: e.at }));
  rep.perPerson = [...person].map(([userId, n]) => ({ userId, name: userId ? (users.get(userId) ?? `Staff ${userId}`) : "Not recorded", ...n })).sort((a, b) => b.deliveries + b.pickups - (a.deliveries + a.pickups));
  rep.perDriverAssigned = [...assigned].map(([userId, stops]) => ({ userId, name: users.get(userId) ?? `Staff ${userId}`, stops })).sort((a, b) => b.stops - a.stops);
  return rep;
}
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
/** Parts of ED-28 with no record kept today (scans, photos, signatures, sync): named on the report, not guessed. */
export const NOT_RECORDED = ["Scan mismatches", "Photo and signature completion", "Phone sync failures", "Truck use"] as const;
