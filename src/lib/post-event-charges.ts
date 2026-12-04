import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments CR-B07, CR-B70 and A106 (Complete Rental System p9 and p26; Abraham's approved list, Dec 3, 2026): charges
 * after the event (damage, a missing item, cleaning, late return, "not ready" at pickup), proposed by staff with the item
 * and a note, and reviewed by the Owner. Admin switch postEventChargesOn (Payments), Off by default (today: the Owner
 * adds a service line by hand). notReadyFeeDollars: the suggested "not ready" fee (empty = none suggested).
 *
 * Approve adds the charge to the order as a service line (the usual Add Service, so totals, tax and the balance follow
 * as today). Decline keeps the line with the reason. Nothing is charged to a card, nothing is sent to the customer;
 * collecting it is the usual payment link or Record Payment. Lines are never deleted.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
type By = { userId: number | null; name: string; role: string };

export const CHARGE_KINDS = ["damage", "missing", "cleaning", "late", "notReady", "other"] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];
export const CHARGE_KIND_LABEL: Record<ChargeKind, string> = {
  damage: "Damage",
  missing: "Missing Item",
  cleaning: "Cleaning",
  late: "Late Return",
  notReady: "Not Ready at Pickup",
  other: "Other",
};

export function postEventChargesOn(s: S): boolean {
  return on(s.postEventChargesOn);
}

/** The suggested "not ready" fee in cents, or null. */
export function notReadyFeeCents(s: S): number | null {
  const t = String(s.notReadyFeeDollars ?? "").trim();
  return /^\d{1,5}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Math.round(Number(t) * 100) : null;
}

export async function chargesFor(orderId: number) {
  return db.select().from(schema.postEventCharges).where(eq(schema.postEventCharges.orderId, orderId)).orderBy(desc(schema.postEventCharges.id));
}

export async function waitingCharges(limit = 100) {
  return db.select().from(schema.postEventCharges).where(eq(schema.postEventCharges.status, "proposed")).orderBy(desc(schema.postEventCharges.id)).limit(limit);
}

/** Staff propose a charge (any signed-in staff). */
export async function proposeCharge(orderId: number, input: { kind: string; item?: string; cents: number; note: string }, by: By): Promise<{ ok: boolean; message: string }> {
  if (!(CHARGE_KINDS as readonly string[]).includes(input.kind)) return { ok: false, message: "Choose what the charge is for." };
  if (!Number.isInteger(input.cents) || input.cents <= 0 || input.cents > 10_000_000) return { ok: false, message: "Enter the amount (more than $0)." };
  const note = input.note.trim().slice(0, 500);
  if (!note) return { ok: false, message: "Describe what happened (the Owner reads it before approving)." };
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const [row] = await db.insert(schema.postEventCharges).values({ orderId, kind: input.kind, item: input.item?.trim().slice(0, 120) || null, amountCents: input.cents, note, proposedBy: by.userId }).returning();
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.post_event_charge_proposed", entityType: "order", entityId: String(orderId), after: { id: row.id, kind: input.kind, cents: input.cents, by: by.name } });
  return { ok: true, message: `Charge of ${usd(input.cents)} sent to the Owner for review. Nothing was charged.` };
}

/** The Owner approves (adds a service line) or declines (with a reason). */
export async function decideCharge(id: number, approve: boolean, reason: string, by: By): Promise<{ ok: boolean; message: string }> {
  if (by.role !== "owner") return { ok: false, message: "Only the Owner approves or declines a charge after the event." };
  const why = reason.trim().slice(0, 300);
  if (!approve && !why) return { ok: false, message: "Say why the charge is declined." };
  // lock the line so a double click cannot add it twice
  const claimed = (await db.execute(sql`UPDATE post_event_charges SET status = ${approve ? "approving" : "declined"}, decided_by = ${by.userId}, decided_at = now() WHERE id = ${id} AND status = 'proposed' RETURNING id`)).rows.length > 0;
  if (!claimed) return { ok: false, message: "This charge was already decided." };
  const [c] = await db.select().from(schema.postEventCharges).where(eq(schema.postEventCharges.id, id));
  if (!approve) {
    if (why) await db.update(schema.postEventCharges).set({ note: `${c.note ?? ""} | Declined: ${why}` }).where(eq(schema.postEventCharges.id, id));
    await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.post_event_charge_declined", entityType: "order", entityId: String(c.orderId), after: { id, reason: why, by: by.name } });
    return { ok: true, message: "Declined. Nothing was added to the order." };
  }
  try {
    const { addService } = await import("@/lib/order-services");
    const label = CHARGE_KIND_LABEL[c.kind as ChargeKind] ?? "Charge";
    const svc = await addService(c.orderId, { name: `${label}${c.item ? `: ${c.item}` : ""}`.slice(0, 80), amount: (c.amountCents / 100).toFixed(2), note: c.note ?? undefined }, by.userId);
    await db.update(schema.postEventCharges).set({ status: "approved", serviceId: svc.id }).where(eq(schema.postEventCharges.id, id));
    await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.post_event_charge_approved", entityType: "order", entityId: String(c.orderId), after: { id, serviceId: svc.id, cents: c.amountCents, by: by.name } });
    return { ok: true, message: `Approved: ${usd(c.amountCents)} added to the order as a service line. Nothing was charged; collect it the usual way.` };
  } catch (e) {
    await db.update(schema.postEventCharges).set({ status: "proposed", decidedBy: null, decidedAt: null }).where(eq(schema.postEventCharges.id, id));
    return { ok: false, message: e instanceof Error ? e.message : "The service line could not be added. Nothing changed." };
  }
}
