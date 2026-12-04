import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, routing): WF-146 CR-B98 CR-B100 CR-B101 CR-B127 A543
 * A545 A546 A547 A549 A553 A554 A555 A556 A557 A559 A563 A565 A566 A567 A568 A571 A572 A578 A582 A586 A587 A588.
 * Switch routePlannerOn (Off = no Route Planner, exactly as today). Free: every distance and drive time is estimated
 * from the map points already saved for each address (straight line times a road factor, at the Owner's average
 * speed), so no paid map service is called. Paid options, not built and Off: Google Routes (about $5 per 1,000 after
 * 10,000 free a month) and Route Optimization (about $10 per 1,000 after 5,000 free a month); shift text messages
 * (A572) would cost per text. Nothing is sent to anyone from here.
 * - A587: how the drive time is worked out: miles in a straight line x routeRoadFactor (1.3) / routeAvgMph (30)
 * - A559: time on site per stop (routeStopMinutes, or a minutes number set for one stop)
 * - A546 / A547: one-click order per driver, by distance (nearest next) or by time (arrive-by first); locked stops keep
 *   their place (A563); "Use This Order" saves it as the Deliveries stop order (the same setting Up and Down saves)
 * - A549: vehicles left out of the one-click order (routeSkipVehicles)
 * - A553 / A554: vehicle weight limits and fuel (vehicleWeightLimits, vehicleFuel), weights from Item Tools
 * - A555 / A556 / A557: an order split over two vehicles (recorded), reload and custom stops (gas, food, warehouse)
 * - A565 / WF-146 / CR-B101 / A571: conflicts: late arrival (impossible travel), weight or load over, one vehicle with
 *   two drivers, a driver not working that day, a stop with no map point, over the daily limit (A588)
 * - A566 / A567 / A568: stops with no driver; take a stop or a whole route off its driver; move a route to a vehicle
 * - CR-B127: the day's operations: conflicts, stops with no driver, late pickups, open pull sheets, estimated cost
 */
type St = Record<string, unknown> | null | undefined;
export const routePlannerOn = (st: St) => st?.routePlannerOn === true;
export class RouteError extends Error {}
type Who = { userId: number | null; role: string };
const manager = (w: Who) => {
  if (w.role !== "owner" && w.role !== "secretary") throw new RouteError("Only the Owner or the Secretary can change routes.");
};
const num = (v: unknown, d: number) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : d;
};
export const avgMph = (st: St) => num(st?.routeAvgMph, 30);
export const roadFactor = (st: St) => num(st?.routeRoadFactor, 1.3);
export const stopMinutes = (st: St) => num(st?.routeStopMinutes, 20);
export const normAddr = (a: string) => a.trim().replace(/\s+/g, " ").toLowerCase();
/** "Name: value" lines, by lower-case name. */
export function namedLines(v: unknown): Map<string, string> {
  return new Map(String(v ?? "").split(/\r?\n/).map((l) => l.match(/^\s*([^:]+?)\s*:\s*(.+?)\s*$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1].toLowerCase(), m[2]]));
}

export type Pt = { lat: number; lng: number };
export function miles(a: Pt, b: Pt): number {
  const r = 3958.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}
/** A545 / A587: estimated minutes to drive between two points. */
export const driveMinutes = (a: Pt, b: Pt, st: St) => Math.round(((miles(a, b) * roadFactor(st)) / avgMph(st)) * 60);

export type PlanStop = {
  key: string;
  orderId: number;
  stop: "delivery" | "pickup" | "custom";
  label: string;
  address: string;
  pt: Pt | null;
  driverId: number | null;
  vehicleId: number | null;
  helperId: number | null;
  items: number;
  weightLbs: number;
  windowFrom: number | null;
  windowTo: number | null;
  minutes: number;
  locked: boolean;
  customId?: number;
};
const ACTIVE = sql`(${schema.orders.status} IN ('CONFIRMED','DELIVERED','PICKED_UP','NEEDS_ATTENTION') OR (${schema.orders.status} IN ('PENDING_PAYMENT','ON_HOLD') AND (${schema.orders.holdExpiresAt} IS NULL OR ${schema.orders.holdExpiresAt} > now() OR ${schema.orders.paidCents} > 0)))`;
const entries = (kind: string) => db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, kind), eq(schema.staffEntries.status, "open")));

export async function pointsFor(addresses: string[]): Promise<Map<string, Pt>> {
  const keys = [...new Set(addresses.filter(Boolean).map(normAddr))];
  if (!keys.length) return new Map();
  const rows = await db.select().from(schema.geocodeCache).where(inArray(schema.geocodeCache.address, keys));
  return new Map(rows.filter((r) => r.lat != null && r.lng != null).map((r) => [r.address, { lat: r.lat!, lng: r.lng! }]));
}

/** The day's stops (deliveries and pickups, plus custom stops), with map points, loads, windows and locks. */
export async function dayStops(day: string, st: St): Promise<PlanStop[]> {
  const rows = await db.select().from(schema.orders).where(and(ACTIVE, or(eq(schema.orders.eventDate, day), eq(schema.orders.pickupDate, day))));
  const ids = rows.map((r) => r.id);
  const lines = ids.length ? await db.select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, ids)) : [];
  const pids = [...new Set(lines.map((l) => l.productId))];
  const weights = new Map((pids.length ? await db.select({ id: schema.itemExtras.productId, w: schema.itemExtras.weightLbs }).from(schema.itemExtras).where(inArray(schema.itemExtras.productId, pids)) : []).map((x) => [x.id, x.w ?? 0]));
  const locks = await entries("stop_lock");
  const mins = await entries("stop_minutes");
  const custom = (await entries("custom_stop")).filter((c) => c.data.day === day);
  const pts = await pointsFor([...rows.map((r) => r.deliveryAddress ?? ""), ...custom.map((c) => String(c.data.address ?? ""))]);
  const { clockMinutes } = await import("@/lib/event-details");
  const out: PlanStop[] = [];
  for (const o of rows) {
    const mine = lines.filter((l) => l.orderId === o.id);
    const d = (o.eventDetails ?? {}) as Record<string, string>;
    for (const stop of ["delivery", "pickup"] as const) {
      if ((stop === "delivery" ? o.eventDate : o.pickupDate) !== day) continue;
      const key = `${o.id}-${stop}`;
      const m = mins.find((x) => x.orderId === o.id && x.data.stop === stop);
      out.push({
        key,
        orderId: o.id,
        stop,
        label: `${stop === "delivery" ? "Delivery" : "Pickup"}, Order number ${orderNumber(o.id)}`,
        address: o.deliveryAddress ?? "",
        pt: o.deliveryAddress ? pts.get(normAddr(o.deliveryAddress)) ?? null : null,
        driverId: stop === "delivery" ? o.deliveryDriverId : o.pickupDriverId,
        vehicleId: stop === "delivery" ? o.deliveryVehicleId : o.pickupVehicleId,
        helperId: stop === "delivery" ? o.deliveryHelperId : o.pickupHelperId,
        items: mine.reduce((a, l) => a + l.qty, 0),
        weightLbs: mine.reduce((a, l) => a + l.qty * (weights.get(l.productId) ?? 0), 0),
        windowFrom: stop === "delivery" && d.windowFrom ? clockMinutes(d.windowFrom) : null,
        windowTo: stop === "delivery" && d.windowTo ? clockMinutes(d.windowTo) : null,
        minutes: m ? Number(m.data.minutes) : stopMinutes(st),
        locked: locks.some((x) => x.orderId === o.id && x.data.stop === stop),
      });
    }
  }
  for (const c of custom)
    out.push({ key: `c${c.id}`, orderId: 0, stop: "custom", label: String(c.data.label ?? "Stop"), address: String(c.data.address ?? ""), pt: c.data.address ? pts.get(normAddr(String(c.data.address))) ?? null : null, driverId: c.data.driverId ? Number(c.data.driverId) : null, vehicleId: null, helperId: null, items: 0, weightLbs: 0, windowFrom: null, windowTo: null, minutes: Number(c.data.minutes ?? 15), locked: false, customId: c.id });
  return out;
}

/** A546 / A547: one-click order. Locked stops keep their place; the rest go nearest-next (distance) or arrive-by first (time). */
export function optimize(stops: PlanStop[], start: Pt | null, by: "distance" | "time"): PlanStop[] {
  const free = stops.filter((s) => !s.locked);
  const ordered: PlanStop[] = [];
  let here = start;
  const pool = [...free];
  while (pool.length) {
    let pick = 0;
    if (by === "time") {
      const w = pool.map((s, i) => ({ i, w: s.windowTo ?? s.windowFrom ?? Number.MAX_SAFE_INTEGER }));
      const best = Math.min(...w.map((x) => x.w));
      const same = w.filter((x) => x.w === best).map((x) => x.i);
      pick = same[0];
      if (here && same.length > 1) pick = same.reduce((a, i) => (pool[i].pt && (!pool[a].pt || miles(here!, pool[i].pt!) < miles(here!, pool[a].pt!)) ? i : a), same[0]);
    } else if (here) {
      pick = pool.reduce((a, s, i) => (s.pt && (!pool[a].pt || miles(here!, s.pt) < miles(here!, pool[a].pt!)) ? i : a), 0);
    }
    const [s] = pool.splice(pick, 1);
    ordered.push(s);
    if (s.pt) here = s.pt;
  }
  // locked stops go back to the place they had
  const out: PlanStop[] = [];
  let k = 0;
  stops.forEach((s) => out.push(s.locked ? s : ordered[k++]));
  return out;
}

export type Timed = PlanStop & { arrive: number | null; driveMin: number | null; late: boolean };
/** A545: arrival estimates for a route in order, starting at `startMin` (minutes after midnight) from `start`. */
export function timeline(stops: PlanStop[], start: Pt | null, startMin: number, st: St): { rows: Timed[]; miles: number; endMin: number | null } {
  let t: number | null = startMin;
  let here = start;
  let total = 0;
  const rows: Timed[] = stops.map((s) => {
    let drive: number | null = null;
    if (here && s.pt) {
      drive = driveMinutes(here, s.pt, st);
      total += miles(here, s.pt) * roadFactor(st);
    } else if (s.pt || here) t = null; // a missing map point: no estimate from here on
    if (t !== null && drive !== null) t += drive;
    if (t !== null && s.windowFrom !== null && t < s.windowFrom) t = s.windowFrom;
    const arrive = t;
    const late = arrive !== null && s.windowTo !== null && arrive > s.windowTo;
    if (t !== null) t += s.minutes;
    if (s.pt) here = s.pt;
    return { ...s, arrive, driveMin: drive, late };
  });
  return { rows, miles: Math.round(total * 10) / 10, endMin: t };
}

export type Conflict = { kind: string; text: string };
/** A565 / WF-146 / CR-B101 / A571 / A588: what does not work on this day. */
export async function conflicts(day: string, stops: PlanStop[], routes: Map<number, ReturnType<typeof timeline>>, st: St): Promise<Conflict[]> {
  const out: Conflict[] = [];
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const vehicles = await db.select().from(schema.vehicles);
  const weightLimits = namedLines(st?.vehicleWeightLimits);
  for (const [driverId, r] of routes) for (const s of r.rows) if (s.late) out.push({ kind: "late", text: `${users.get(driverId) ?? "Driver"}: ${s.label} is estimated after its arrive-by time.` });
  for (const s of stops) if (!s.pt && s.stop !== "custom") out.push({ kind: "no_point", text: `${s.label}: no map point for the address, so no drive time.` });
  for (const v of vehicles) {
    const mine = stops.filter((s) => s.vehicleId === v.id);
    if (!mine.length) continue;
    const drivers = [...new Set(mine.map((s) => s.driverId).filter((d): d is number => d !== null))];
    if (drivers.length > 1) out.push({ kind: "vehicle_two_drivers", text: `${v.name} is given to ${drivers.map((d) => users.get(d) ?? d).join(" and ")} on the same day.` });
    const items = mine.reduce((a, s) => a + s.items, 0);
    if (v.capacity && items > v.capacity) out.push({ kind: "load", text: `${v.name} has ${items} items, more than the ${v.capacity} it carries.` });
    const limit = Number(weightLimits.get(v.name.toLowerCase()) ?? 0);
    const w = mine.reduce((a, s) => a + s.weightLbs, 0);
    if (limit > 0 && w > limit) out.push({ kind: "weight", text: `${v.name} carries about ${w} pounds, more than its ${limit} pound limit.` });
  }
  const sch = await import("@/lib/staff-schedules");
  if (sch.schedulesOn((st ?? {}) as Record<string, unknown>)) {
    const list = sch.parseSchedules(st?.staffSchedules);
    for (const d of new Set(stops.map((s) => s.driverId).filter((x): x is number => x !== null))) if (!sch.worksOn(list, users.get(d), day)) out.push({ kind: "crew", text: `${users.get(d) ?? "A driver"} has stops but does not work on this day.` });
  }
  const limit = Number(st?.dailyDeliveryLimit ?? 0);
  const dCount = stops.filter((s) => s.stop === "delivery").length;
  if (limit > 0 && dCount > limit) out.push({ kind: "daily_limit", text: `${dCount} deliveries, more than the daily limit of ${limit}.` });
  return out;
}

export async function startPoint(st: St): Promise<Pt | null> {
  const a = String(st?.stockAddress ?? "").trim();
  return a ? (await pointsFor([a])).get(normAddr(a)) ?? null : null;
}

/** The whole day: routes per driver (in the saved stop order), stops with no driver, conflicts, and the totals. */
export async function plan(day: string, st: St) {
  const so = await import("@/lib/stop-order");
  const saved = so.parseStopOrder(st?.deliveryStopOrder)[day];
  const stops = so.applyStopOrder(await dayStops(day, st), (s) => s.key, saved);
  const start = await startPoint(st);
  const startMin = (await import("@/lib/event-details")).clockMinutes(String(st?.routeStartTime || "9:00")) ?? 540; // the Deliveries route start time (decided item A43); empty = 9 AM
  const byDriver = new Map<number, PlanStop[]>();
  for (const s of stops) if (s.driverId !== null) byDriver.set(s.driverId, [...(byDriver.get(s.driverId) ?? []), s]);
  const routes = new Map([...byDriver].map(([d, list]) => [d, timeline(list, start, startMin, st)] as const));
  const unscheduled = stops.filter((s) => s.driverId === null && s.stop !== "custom");
  const found = await conflicts(day, stops, routes, st);
  const totalMiles = [...routes.values()].reduce((a, r) => a + r.miles, 0);
  const perMile = Number(String(st?.routeCostPerMile ?? "").replace(/[$,]/g, "")) || 0;
  return { stops, start, startMin, routes, unscheduled, conflicts: found, totalMiles: Math.round(totalMiles * 10) / 10, costCents: Math.round(totalMiles * perMile * 100) };
}

/** CR-B127: the day's operations. */
export async function operations(day: string, today: string, st: St) {
  const p = await plan(day, st);
  const late = await db.select({ id: schema.orders.id, pickupDate: schema.orders.pickupDate }).from(schema.orders).where(and(eq(schema.orders.status, "DELIVERED"), sql`${schema.orders.pickupDate} < ${today}`));
  const closed = (await entries("pull_close")).filter((c) => c.data.day === day).map((c) => `${c.orderId}-${String(c.data.stop)}`);
  const openPull = p.stops.filter((s) => s.stop !== "custom" && !closed.includes(s.key)).length;
  return { conflicts: p.conflicts.length, unscheduled: p.unscheduled.length, latePickups: late, openPullSheets: openPull, costCents: p.costCents, miles: p.totalMiles };
}

/** A546: save the one-click order as the day's stop order. record: saveSetting "deliveryStopOrder" (settings history). */
export async function saveOrder(day: string, keys: string[], st: St, who: Who) {
  manager(who);
  const so = await import("@/lib/stop-order");
  const all = so.parseStopOrder(st?.deliveryStopOrder);
  all[day] = keys.filter((k) => /^\d{1,9}-(delivery|pickup)$/.test(k));
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("deliveryStopOrder" as never, JSON.stringify(all) as never, who.userId, "Route Planner: one-click order");
}

/** Every Route Planner change also writes the audit log (O26). */
async function routeAudit(who: Who, action: string, entityType: string, entityId: number | string, after: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ userId: who.userId, action, entityType, entityId: String(entityId), before: null, after } as never);
}
const lockedStop = async (orderId: number, stop: string) => (await entries("stop_lock")).some((x) => x.orderId === orderId && x.data.stop === stop);
/** A563: lock or unlock a stop. record: staff_entries "stop_lock" and auditLog "route.stop_lock". */
export async function setLock(orderId: number, stop: string, lock: boolean, who: Who) {
  manager(who);
  const cur = (await entries("stop_lock")).filter((x) => x.orderId === orderId && x.data.stop === stop);
  if (lock && !cur.length) await db.insert(schema.staffEntries).values({ kind: "stop_lock", orderId, userId: who.userId, data: { stop } });
  if (!lock) for (const c of cur) await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, c.id));
  await routeAudit(who, "route.stop_lock", "order", orderId, { stop, locked: lock });
}
/** A559: minutes on site for one stop. record: staff_entries "stop_minutes" and auditLog "route.stop_minutes". */
export async function setMinutes(orderId: number, stop: string, minutes: number, who: Who) {
  manager(who);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw new RouteError("Minutes on site: a whole number from 1 to 600.");
  for (const c of (await entries("stop_minutes")).filter((x) => x.orderId === orderId && x.data.stop === stop)) await db.update(schema.staffEntries).set({ status: "replaced" }).where(eq(schema.staffEntries.id, c.id));
  await db.insert(schema.staffEntries).values({ kind: "stop_minutes", orderId, userId: who.userId, data: { stop, minutes } });
  await routeAudit(who, "route.stop_minutes", "order", orderId, { stop, minutes });
}
/** A557 / A556: a custom stop (gas, food, warehouse reload) on a driver's route. record: staff_entries "custom_stop" and auditLog "route.custom_stop". */
export async function addCustomStop(day: string, driverId: number, label: string, address: string, minutes: number, who: Who) {
  manager(who);
  const l = label.trim().slice(0, 60);
  if (!l || /[<>]/.test(l + address)) throw new RouteError("Give the stop a plain name.");
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) throw new RouteError("Minutes: a whole number from 1 to 600.");
  const [r] = await db.insert(schema.staffEntries).values({ kind: "custom_stop", userId: who.userId, data: { day, driverId, label: l, address: address.trim().slice(0, 200), minutes } }).returning({ id: schema.staffEntries.id });
  await routeAudit(who, "route.custom_stop", "staff_entry", r.id, { day, driverId, label: l });
  return r.id;
}
export async function removeCustomStop(id: number, who: Who) {
  manager(who);
  await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(and(eq(schema.staffEntries.id, id), eq(schema.staffEntries.kind, "custom_stop")));
  await routeAudit(who, "route.custom_stop_removed", "staff_entry", id, {});
}
/** A555: an order split over vehicles (recorded for the crew; the order keeps one vehicle per stop). */
export async function recordSplit(orderId: number, stop: string, note: string, who: Who) {
  manager(who);
  const n = note.trim().slice(0, 300);
  if (!n || /[<>]/.test(n)) throw new RouteError("Write which items go on which vehicle.");
  await db.insert(schema.staffEntries).values({ kind: "stop_split", orderId, userId: who.userId, data: { stop, note: n } });
  await routeAudit(who, "route.stop_split", "order", orderId, { stop, note: n });
}
export async function splitsFor(orderIds: number[]) {
  if (!orderIds.length) return [];
  return db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "stop_split"), eq(schema.staffEntries.status, "open"), inArray(schema.staffEntries.orderId, orderIds)));
}
/** A567: take a stop off its driver (a locked stop is refused). */
export async function unscheduleStop(orderId: number, stop: "delivery" | "pickup", who: Who) {
  manager(who);
  if (await lockedStop(orderId, stop)) throw new RouteError("This stop is locked. Unlock it first.");
  await (await import("@/lib/drivers")).assignDriver(orderId, stop, null, who.userId);
}
/** A567: take a whole route off its driver (locked stops stay). Returns how many stops were taken off. */
export async function unscheduleRoute(day: string, driverId: number, st: St, who: Who) {
  manager(who);
  let n = 0;
  for (const s of (await dayStops(day, st)).filter((x) => x.driverId === driverId && x.stop !== "custom" && !x.locked)) {
    await (await import("@/lib/drivers")).assignDriver(s.orderId, s.stop as "delivery" | "pickup", null, who.userId);
    n++;
  }
  return n;
}
/** A568: give a driver's whole route to another vehicle (helpers stay). */
export async function routeToVehicle(day: string, driverId: number, vehicleId: number, st: St, who: Who) {
  manager(who);
  const V = await import("@/lib/vehicles");
  let n = 0;
  for (const s of (await dayStops(day, st)).filter((x) => x.driverId === driverId && x.stop !== "custom")) {
    try {
      await V.assignCrew(s.orderId, s.stop as "delivery" | "pickup", vehicleId, s.helperId, who.userId);
    } catch (e) {
      if (e instanceof V.VehicleError) throw new RouteError(e.message);
      throw e;
    }
    n++;
  }
  return n;
}
export const skippedVehicles = (st: St) => new Set(String(st?.routeSkipVehicles ?? "").split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean));
