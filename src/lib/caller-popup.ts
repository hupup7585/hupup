import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { usPhone } from "@/lib/phone";

/** One call on the line now, with the customer its caller ID matches (identity not confirmed). */
export type LiveCaller = {
  callSid: string;
  from: string | null;
  startedAt: Date;
  customer: { id: number; name: string | null } | null;
  orders: { id: number; eventDate: string; status: string }[];
};

/**
 * New plan C2 (Rental spec 10.2, checklist #1): the calls on the line right now (started in the last 15 minutes and
 * not ended), each with the saved customer whose phone matches the caller ID and their last 3 orders. A caller ID
 * match never confirms who is calling: staff still confirm identity before giving private details.
 */
export async function liveCallers(now = new Date()): Promise<LiveCaller[]> {
  const since = new Date(now.getTime() - 15 * 60_000);
  const calls = await db
    .select({ callSid: schema.callSessions.callSid, from: schema.callSessions.fromNumber, startedAt: schema.callSessions.startedAt })
    .from(schema.callSessions)
    .where(and(eq(schema.callSessions.status, "in_progress"), gt(schema.callSessions.startedAt, since)))
    .orderBy(desc(schema.callSessions.startedAt))
    .limit(20);
  if (!calls.length) return [];
  const phones = [...new Set(calls.map((c) => usPhone(c.from ?? "")).filter((p): p is string => Boolean(p)))];
  const custs = phones.length ? await db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.phone, phones)) : [];
  const ids = custs.map((c) => c.id);
  const ords = ids.length
    ? await db.select({ id: schema.orders.id, customerId: schema.orders.customerId, eventDate: schema.orders.eventDate, status: schema.orders.status }).from(schema.orders).where(inArray(schema.orders.customerId, ids)).orderBy(desc(schema.orders.eventDate))
    : [];
  return calls.map((c) => {
    const p = usPhone(c.from ?? "");
    const cust = p ? custs.find((x) => x.phone === p) : undefined;
    return {
      callSid: c.callSid,
      from: p,
      startedAt: c.startedAt,
      customer: cust ? { id: cust.id, name: cust.name } : null,
      orders: cust ? ords.filter((o) => o.customerId === cust.id).slice(0, 3).map((o) => ({ id: o.id, eventDate: o.eventDate, status: String(o.status) })) : [],
    };
  });
}
