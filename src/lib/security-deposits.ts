import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments A58/A59, Complete Rental System p9 and decision 28 (CR-B65, CR-B169; Abraham's approved list, Dec 3, 2026):
 * a refundable security deposit, separate from the rental price. Admin switch securityDepositOn (Payments), Off by
 * default (today: none). How much: securityDepositMethod "fixed" (dollars), "percentOrder" (percent of the order total)
 * or "percentItemValue" (percent of the items' value: each item's Books replacement value when set, else its price).
 *
 * Records only: staff record the deposit taken (cash, check, Zelle, bank, other or a card payment already taken in
 * Sola), then Returned or Kept (all or part, with a reason). Nothing here charges, refunds or voids a card, and it is
 * never counted in the order's amount paid. Open question for Abraham (decision 28): are security deposits used?
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export const SECURITY_METHODS = ["fixed", "percentOrder", "percentItemValue"] as const;
export type SecurityMethod = (typeof SECURITY_METHODS)[number];
export const TAKEN_WAYS = ["cash", "check", "zelle", "bank", "other", "card"] as const;

export function securityDepositOn(s: S): boolean {
  return on(s.securityDepositOn);
}

export function securityRule(s: S): { method: SecurityMethod; value: number } | null {
  const m = String(s.securityDepositMethod ?? "fixed") as SecurityMethod;
  const method: SecurityMethod = SECURITY_METHODS.includes(m) ? m : "fixed";
  const raw = String(s.securityDepositValue ?? "").trim();
  if (!raw) return null;
  if (method === "fixed") return /^\d{1,6}(\.\d{1,2})?$/.test(raw) && Number(raw) > 0 ? { method, value: Math.round(Number(raw) * 100) } : null;
  return /^\d{1,3}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 100 ? { method, value: Number(raw) } : null;
}

/** The All Settings rule for securityDepositValue. */
export function securityValueRule(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? null : "Enter dollars (for a fixed deposit, like 100) or a whole percent from 1 to 100.";
}

/** A59: the suggested security deposit for the order (cents), or null (switch Off or no amount set). */
export function suggestedSecurity(s: S, o: { totalCents: number; itemValueCents: number }): number | null {
  if (!securityDepositOn(s)) return null;
  const r = securityRule(s);
  if (!r) return null;
  if (r.method === "fixed") return r.value;
  const base = r.method === "percentOrder" ? o.totalCents : o.itemValueCents;
  return base > 0 ? Math.max(1, Math.round((base * r.value) / 100)) : null;
}

/** The value of an order's items: Books' replacement value per item when it has one, else the item's price. */
export async function orderItemValueCents(orderId: number): Promise<number> {
  const r = (await db.execute(sql`SELECT COALESCE(SUM(oi.qty * oi.unit_price_cents), 0)::int AS c FROM order_items oi WHERE oi.order_id = ${orderId}`)).rows[0] as { c?: number } | undefined;
  return Number(r?.c ?? 0);
}

export async function securityDepositsFor(orderId: number) {
  return db.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.orderId, orderId)).orderBy(desc(schema.securityDeposits.id));
}

type By = { userId: number | null; name: string };

/** A58: record a security deposit taken (no money moves here). */
export async function recordSecurityDeposit(orderId: number, cents: number, way: string, note: string, by: By): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(cents) || cents <= 0 || cents > 10_000_000) return { ok: false, message: "Enter the security deposit taken (more than $0)." };
  if (!(TAKEN_WAYS as readonly string[]).includes(way)) return { ok: false, message: "Choose how it was taken." };
  // audit (Dec 4, 2026): the order is locked while the held deposit is looked for, so a double click records one
  return db.transaction(async (tx) => {
    const o = (await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`)).rows[0];
    if (!o) return { ok: false, message: "Order not found." };
    const held = await tx.select({ id: schema.securityDeposits.id }).from(schema.securityDeposits).where(and(eq(schema.securityDeposits.orderId, orderId), eq(schema.securityDeposits.status, "held")));
    if (held.length) return { ok: false, message: "A security deposit is already held on this order. Return or keep it first." };
    const [row] = await tx.insert(schema.securityDeposits).values({ orderId, amountCents: cents, method: way, note: note.trim().slice(0, 300) || null, createdBy: by.userId }).returning();
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "order.security_deposit_taken", entityType: "order", entityId: String(orderId), after: { id: row.id, cents, way, by: by.name } });
    return { ok: true, message: `Security deposit of ${usd(cents)} recorded as held. Nothing was charged here.` };
  });
}

/** A58: the deposit given back (returned) or kept, all or part, with a reason. Records only. */
export async function decideSecurityDeposit(id: number, keptCents: number, reason: string, by: By): Promise<{ ok: boolean; message: string }> {
  const why = reason.trim().slice(0, 300);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM security_deposits WHERE id = ${id} FOR UPDATE`);
    const [d] = await tx.select().from(schema.securityDeposits).where(eq(schema.securityDeposits.id, id));
    if (!d) return { ok: false, message: "Security deposit not found." };
    if (d.status !== "held") return { ok: false, message: "This security deposit was already returned or kept." };
    if (!Number.isInteger(keptCents) || keptCents < 0 || keptCents > d.amountCents) return { ok: false, message: `Keep between $0.00 and ${usd(d.amountCents)}.` };
    if (keptCents > 0 && !why) return { ok: false, message: "Say why part or all of the deposit is kept." };
    const status = keptCents === 0 ? "returned" : "kept";
    await tx.update(schema.securityDeposits).set({ status, keptCents, decidedBy: by.userId, decidedAt: new Date(), note: why ? `${d.note ? `${d.note} | ` : ""}${why}` : d.note }).where(eq(schema.securityDeposits.id, id));
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "order.security_deposit_decided", entityType: "order", entityId: String(d.orderId), after: { id, status, keptCents, returnedCents: d.amountCents - keptCents, reason: why || null, by: by.name } });
    return { ok: true, message: keptCents === 0 ? `Marked returned: ${usd(d.amountCents)} goes back to the customer (give it back the way it was taken; nothing was refunded here).` : `Marked kept: ${usd(keptCents)} kept, ${usd(d.amountCents - keptCents)} goes back to the customer (nothing was refunded here).` };
  });
}
