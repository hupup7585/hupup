import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-4.2-8 (Website-First p.5, Dec 3, 2026): an order opened from the call log shows nothing private (name,
 * phone, email, address, payments, notes) until staff tick "Identity Confirmed This Call". The tick is saved in the
 * Activity log with who, when and which call, so it is asked once per call and order. Behind the Owner's switch
 * identityCheckOn (default Off = the order opens in full, as today). Orders opened any other way are not affected.
 */
const CALL_SID = /^[A-Za-z0-9]{10,64}$/;

/** The call this page was opened from, or null (a link from anywhere else, or a bad value). */
export function callFromLink(raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  return CALL_SID.test(v) ? v : null;
}

export async function identityConfirmed(orderId: number, callSid: string): Promise<boolean> {
  const rows = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "identity.confirmed"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.id))
    .limit(200);
  return rows.some((r) => (r.after as { call?: string } | null)?.call === callSid);
}

/** Does the page need the tick first? Only with the switch on, opened from a call, and not yet ticked for it. */
export async function identityGate(st: Record<string, unknown>, orderId: number, rawCall: unknown): Promise<{ call: string } | null> {
  if (st.identityCheckOn !== true) return null;
  const call = callFromLink(rawCall);
  if (!call) return null;
  return (await identityConfirmed(orderId, call)) ? null : { call };
}

/** Whether the caller's number is the customer's (a yes or no only; the number itself stays hidden). */
export async function callerMatchesCustomer(callSid: string, customerPhone: string | null | undefined): Promise<boolean | null> {
  const [c] = await db.select({ from: schema.callSessions.fromNumber }).from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)).limit(1);
  if (!c?.from || !customerPhone) return null;
  const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
  return digits(c.from) === digits(customerPhone);
}

export async function confirmIdentity(orderId: number, callSid: string, userId: number | null): Promise<boolean> {
  // Audit (Dec 3, 2026): only for a real call and a real order
  const [c] = await db.select({ id: schema.callSessions.callSid }).from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)).limit(1);
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!c || !o) return false;
  await db.insert(schema.auditLog).values({ userId, action: "identity.confirmed", entityType: "order", entityId: String(orderId), after: { call: callSid } });
  return true;
}
