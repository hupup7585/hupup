import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/**
 * Payments A101 (Abraham's approved list, Dec 3, 2026): loyalty points, a ledger per customer. Admin switch loyaltyOn
 * (Payments), Off by default (today: no points). loyaltyPointsPerDollar: points earned per whole dollar paid (Admin);
 * loyaltyPointValueCents: what one point is worth when used (Admin, shown to staff only).
 * Staff add the points for a paid order (worked out from what was paid) or add or take off points by hand with a note.
 * Points used are written down only: any discount for them is given the usual way on the order. Nothing is charged,
 * refunded or sent to the customer. Lines are never deleted (a mistake is fixed with a line the other way).
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
type By = { userId: number | null; name: string };

export function loyaltyOn(s: S): boolean {
  return on(s.loyaltyOn);
}
const posInt = (v: unknown, d: number) => {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : d;
};
export const pointsPerDollar = (s: S) => posInt(s.loyaltyPointsPerDollar, 1);
export const pointValueCents = (s: S) => posInt(s.loyaltyPointValueCents, 1);

/** Points for a paid amount (whole dollars only). */
export const pointsFor = (s: S, paidCents: number) => Math.max(0, Math.floor(paidCents / 100)) * pointsPerDollar(s);

export async function loyaltyBalance(customerId: number): Promise<number> {
  const r = (await db.execute(sql`SELECT COALESCE(SUM(points), 0)::int AS p FROM loyalty_entries WHERE customer_id = ${customerId}`)).rows[0] as { p?: number } | undefined;
  return Number(r?.p ?? 0);
}

export async function loyaltyLines(customerId: number, limit = 50) {
  return db.select().from(schema.loyaltyEntries).where(eq(schema.loyaltyEntries.customerId, customerId)).orderBy(desc(schema.loyaltyEntries.id)).limit(limit);
}

/** Add (+) or take off (-) points by hand, with a note. Never below zero. */
export async function addLoyaltyPoints(customerId: number, points: number, note: string, by: By, orderId: number | null = null): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000) return { ok: false, message: "Enter a whole number of points (not 0)." };
  const why = note.trim().slice(0, 200);
  if (!why) return { ok: false, message: "Add a note (what the points are for)." };
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(771101, ${customerId})`);
    const [c] = await tx.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
    if (!c) return { ok: false, message: "Customer not found." };
    const r = (await tx.execute(sql`SELECT COALESCE(SUM(points), 0)::int AS p FROM loyalty_entries WHERE customer_id = ${customerId}`)).rows[0] as { p?: number } | undefined;
    const have = Number(r?.p ?? 0);
    if (have + points < 0) return { ok: false, message: `The customer has ${have} points.` };
    await tx.insert(schema.loyaltyEntries).values({ customerId, points, orderId, note: why, byUser: by.userId });
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "customer.loyalty_points", entityType: "customer", entityId: String(customerId), after: { points, orderId, note: why, balance: have + points, by: by.name } });
    return { ok: true, message: `${points > 0 ? "Added" : "Took off"} ${Math.abs(points)} points. Balance: ${have + points}.` };
  });
}

/**
 * Points for a paid order, from what was paid. Audit (Dec 4, 2026): pressed after the deposit and again after the
 * balance, it adds only the points not yet added for this order (before, the first press locked out the rest), and a
 * double click adds them once (the check and the line are written under the customer's lock).
 */
export async function earnForOrder(s: S, orderId: number, by: By): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select({ id: schema.orders.id, customerId: schema.orders.customerId, paidCents: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o?.customerId) return { ok: false, message: "This order has no customer." };
  const customerId = o.customerId;
  const due = pointsFor(s, o.paidCents);
  if (due <= 0) return { ok: false, message: "Nothing paid on this order yet." };
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(771101, ${customerId})`);
    const e = (await tx.execute(sql`SELECT COALESCE(SUM(points), 0)::int AS p FROM loyalty_entries WHERE order_id = ${orderId} AND points > 0`)).rows[0] as { p?: number } | undefined;
    const pts = due - Number(e?.p ?? 0);
    if (pts <= 0) return { ok: false, message: "Points for this order were already added." };
    const b = (await tx.execute(sql`SELECT COALESCE(SUM(points), 0)::int AS p FROM loyalty_entries WHERE customer_id = ${customerId}`)).rows[0] as { p?: number } | undefined;
    const have = Number(b?.p ?? 0);
    const note = `Order number ${orderNumber(orderId)}`; // the order number staff see, never the internal id (the id stays in orderId)
    await tx.insert(schema.loyaltyEntries).values({ customerId, points: pts, orderId, note, byUser: by.userId });
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "customer.loyalty_points", entityType: "customer", entityId: String(customerId), after: { points: pts, orderId, note, balance: have + pts, by: by.name } });
    return { ok: true, message: `Added ${pts} points. Balance: ${have + pts}.` };
  });
}
