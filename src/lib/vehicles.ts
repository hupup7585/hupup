import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-8-2 / WF-8-6 (Website-First p.7, Dec 3, 2026): vehicles and helpers on delivery and pickup stops, behind
 * the Owner's switch vehiclesOn (default Off = not shown, as today). The Owner keeps a list of vehicles (name, how many
 * items it can carry in a day, on or off); staff choose a vehicle and a helper for each stop on the order page. Warnings,
 * never blocks: a vehicle loaded past its daily amount, a helper who is also the driver, or a vehicle or helper that is
 * off or no longer active. Every change is in the activity log.
 */
export type Stop = "delivery" | "pickup";
export const VEHICLE_NAME_MAX = 40;

export class VehicleError extends Error {}

export const vehiclesOn = (s: Record<string, unknown>) => s.vehiclesOn === true;

export async function listVehicles(activeOnly = false) {
  const q = db.select().from(schema.vehicles);
  return (activeOnly ? q.where(eq(schema.vehicles.active, true)) : q).orderBy(asc(schema.vehicles.name));
}

/** Checks what the Owner typed: a name, and how many items (empty = not checked). */
export function parseVehicle(nameRaw: unknown, capacityRaw: unknown): { name: string; capacity: number | null } {
  const name = String(nameRaw ?? "").replace(/\s+/g, " ").trim();
  if (!name || name.length > VEHICLE_NAME_MAX) throw new VehicleError(`Type the vehicle's name (up to ${VEHICLE_NAME_MAX} letters).`);
  if (/[<>]/.test(name)) throw new VehicleError("The name: plain words, without < or >.");
  const c = String(capacityRaw ?? "").trim();
  if (!c) return { name, capacity: null };
  if (!/^\d{1,4}$/.test(c) || Number(c) < 1) throw new VehicleError("How many items it carries: a whole number from 1, or empty.");
  return { name, capacity: Number(c) };
}

async function nameTaken(name: string, exceptId: number | null) {
  const [r] = await db.select({ id: schema.vehicles.id }).from(schema.vehicles).where(sql`lower(${schema.vehicles.name}) = ${name.toLowerCase()}`).limit(1);
  return Boolean(r && r.id !== exceptId);
}

/** Audit (Dec 3, 2026): two saves of one name at once: the database's name index refuses the second; same message. */
async function sameName<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const x = e as { code?: string; cause?: { code?: string } };
    if ((x.code ?? x.cause?.code) === "23505") throw new VehicleError("A vehicle with this name is already on the list.");
    throw e;
  }
}

export async function addVehicle(nameRaw: unknown, capacityRaw: unknown, userId: number | null) {
  const v = parseVehicle(nameRaw, capacityRaw);
  if (await nameTaken(v.name, null)) throw new VehicleError("A vehicle with this name is already on the list.");
  const [row] = await sameName(() => db.insert(schema.vehicles).values({ ...v, createdBy: userId }).returning());
  await db.insert(schema.auditLog).values({ userId, action: "vehicle.added", entityType: "vehicle", entityId: String(row.id), after: v });
  return row;
}

export async function updateVehicle(id: number, nameRaw: unknown, capacityRaw: unknown, active: boolean, userId: number | null) {
  const [before] = await db.select().from(schema.vehicles).where(eq(schema.vehicles.id, id)).limit(1);
  if (!before) throw new VehicleError("That vehicle is not on the list.");
  const v = parseVehicle(nameRaw, capacityRaw);
  if (await nameTaken(v.name, id)) throw new VehicleError("A vehicle with this name is already on the list.");
  await sameName(() => db.update(schema.vehicles).set({ ...v, active }).where(eq(schema.vehicles.id, id)));
  await db.insert(schema.auditLog).values({ userId, action: "vehicle.changed", entityType: "vehicle", entityId: String(id), before: { name: before.name, capacity: before.capacity, active: before.active }, after: { ...v, active } });
}

type OrderRow = typeof schema.orders.$inferSelect;
/** One stop's crew fields as values, and the column names to update. */
const crewOf = (o: OrderRow, stop: Stop) =>
  stop === "delivery"
    ? { vehicle: o.deliveryVehicleId, helper: o.deliveryHelperId, driver: o.deliveryDriverId, day: o.eventDate as string | null, set: (v: number | null, h: number | null) => ({ deliveryVehicleId: v, deliveryHelperId: h }) }
    : { vehicle: o.pickupVehicleId, helper: o.pickupHelperId, driver: o.pickupDriverId, day: o.pickupDate as string | null, set: (v: number | null, h: number | null) => ({ pickupVehicleId: v, pickupHelperId: h }) };

/** Sets the vehicle and the helper of one stop (null = none). A vehicle that is off or a helper who is not active staff is refused. */
export async function assignCrew(orderId: number, stop: Stop, vehicleId: number | null, helperId: number | null, userId: number | null) {
  // Audit (Dec 3, 2026): read, change and log in one step with the order locked, so two saves at once log true values
  await db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).for("update").limit(1);
    if (!o) throw new VehicleError("Order not found.");
    const c = crewOf(o, stop);
    const before = { vehicleId: c.vehicle, helperId: c.helper };
    if (vehicleId !== null && vehicleId !== before.vehicleId) {
      const [v] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, vehicleId)).limit(1);
      if (!v || !v.active) throw new VehicleError("Choose a vehicle that is on the list and in use.");
    }
    if (helperId !== null && helperId !== before.helperId) {
      const [u] = await tx.select({ id: schema.adminUsers.id, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, helperId)).limit(1);
      if (!u || !u.active) throw new VehicleError("Choose a helper from the active staff.");
    }
    if (before.vehicleId === vehicleId && before.helperId === helperId) return;
    await tx.update(schema.orders).set(c.set(vehicleId, helperId)).where(eq(schema.orders.id, orderId));
    await tx.insert(schema.auditLog).values({ userId, action: `order.${stop}_crew`, entityType: "order", entityId: String(orderId), before, after: { vehicleId, helperId } });
  });
}

/** Warnings for one stop of an order (staff words): capacity on that day, helper is the driver, a vehicle that is off. */
export async function crewWarnings(orderId: number, stop: Stop): Promise<string[]> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return [];
  const c = crewOf(o, stop);
  const out: string[] = [];
  const label = stop === "delivery" ? "Delivery" : "Pickup";
  const helper = c.helper;
  if (helper !== null && helper === c.driver) out.push(`${label}: the helper is also the driver.`);
  if (helper !== null) {
    const [u] = await db.select({ name: schema.adminUsers.name, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, helper)).limit(1);
    if (!u || !u.active) out.push(`${label}: the helper${u ? ` (${u.name})` : ""} is no longer active staff.`);
  }
  const vehicleId = c.vehicle;
  const day = c.day;
  if (vehicleId === null || !day) return out;
  const [v] = await db.select().from(schema.vehicles).where(eq(schema.vehicles.id, vehicleId)).limit(1);
  if (!v) return out;
  if (!v.active) out.push(`${label}: ${v.name} is turned off on the vehicle list.`);
  if (v.capacity) {
    const load = await vehicleLoad(vehicleId, day);
    if (load.items > v.capacity) out.push(`${label}: ${v.name} has ${load.items} items on ${day} (${load.stops} stops), more than the ${v.capacity} it carries.`);
  }
  return out;
}

/** The items a vehicle carries on a day: deliveries that day plus pickups that day, cancelled orders and expired holds left out. */
export async function vehicleLoad(vehicleId: number, day: string): Promise<{ items: number; stops: number }> {
  const stops = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      and(
        // audit (Dec 3, 2026): booked orders and holds still running (a staff hold too); not cancelled or expired holds
        sql`(${schema.orders.status} IN ('CONFIRMED','DELIVERED','PICKED_UP','NEEDS_ATTENTION') OR (${schema.orders.status} IN ('PENDING_PAYMENT','ON_HOLD') AND (${schema.orders.holdExpiresAt} IS NULL OR ${schema.orders.holdExpiresAt} > now() OR ${schema.orders.paidCents} > 0)))`,
        or(and(eq(schema.orders.deliveryVehicleId, vehicleId), eq(schema.orders.eventDate, day)), and(eq(schema.orders.pickupVehicleId, vehicleId), eq(schema.orders.pickupDate, day))),
      ),
    );
  if (!stops.length) return { items: 0, stops: 0 };
  const [r] = await db
    .select({ n: sql<number>`COALESCE(SUM(${schema.orderItems.qty}), 0)::int` })
    .from(schema.orderItems)
    .where(inArray(schema.orderItems.orderId, stops.map((s) => s.id)));
  return { items: Number(r?.n ?? 0), stops: stops.length };
}
