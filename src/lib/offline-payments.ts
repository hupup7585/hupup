import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Website-First specification p7 and Complete Rental System p10 (Dec 3, 2026): payments recorded by hand (cash, check,
 * Zelle, bank transfer, other) with staff identity, time, reference and, when the Owner wants it, a review mark.
 * Three Admin switches, each Off to start, so nothing changes until the Owner turns one on:
 * - offlineBankTransferOn: "Bank Transfer" is offered in Record a Payment, booked as "bank" (the books' own method)
 * - offlineReferenceRequired: never (today) | checkAndBank | allOffline: those methods need a reference, saved on the
 *   book entry's check number box and shown in the order's payment list
 * - offlineAwaitingReview: a payment recorded by someone who is not the Owner gets a review mark (its
 *   order.payment_recorded line in the activity log says awaitingReview); the Owner's Mark Checked adds an
 *   order.offline_review_checked line. Only a mark: no money moves and the order's status is worked out as today.
 */

type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

export const BANK_METHOD = "bank";
export const BANK_LABEL = "Bank Transfer";
/** Every method recorded by hand that is not a card (a card payment by Sola has its own Sola reference rule). */
export const OFFLINE_METHODS = ["cash", "check", "zelle", "bank", "other"] as const;
export type ReferenceRule = "never" | "checkAndBank" | "allOffline";

export function bankTransferOn(s: S): boolean {
  return on(s.offlineBankTransferOn);
}

export function referenceRule(s: S): ReferenceRule {
  const v = s.offlineReferenceRequired;
  return v === "checkAndBank" || v === "allOffline" ? v : "never";
}

/** Does recording this method (as stored: cash, check, zelle, bank, other) need a reference? */
export function referenceNeeded(s: S, method: string): boolean {
  const r = referenceRule(s);
  if (r === "checkAndBank") return method === "check" || method === "bank";
  if (r === "allOffline") return (OFFLINE_METHODS as readonly string[]).includes(method);
  return false;
}

/** A reference as saved: one line, up to 60 characters. */
export function cleanReference(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

export const REFERENCE_MISSING = "Enter the reference for this payment (the check number, the transfer reference or the receipt number).";

/** Is a payment recorded by this person marked for the Owner's review? Never the Owner's own. */
export function needsReview(s: S, role: string | null | undefined, method: string): boolean {
  return on(s.offlineAwaitingReview) && role !== "owner" && (OFFLINE_METHODS as readonly string[]).includes(method);
}

export type WaitingPayment = { id: number; cents: number; method: string; methodName: string | null; reference: string | null; by: string | null; at: Date };

const waitingWhere = sql`a.action = 'order.payment_recorded' AND a.entity_type = 'order' AND a.after->>'awaitingReview' = 'true'
  AND NOT EXISTS (SELECT 1 FROM audit_log c WHERE c.action = 'order.offline_review_checked' AND c.entity_id = a.entity_id AND c.after->>'recordedId' = a.id::text)`;

/** This order's payments recorded by hand that still wait for the Owner's review, oldest first. */
export async function offlineAwaitingReview(orderId: number): Promise<WaitingPayment[]> {
  const rows = (
    await db.execute(sql`SELECT a.id, a.after, a.created_at, u.name AS user_name FROM audit_log a LEFT JOIN admin_users u ON u.id = a.user_id
      WHERE ${waitingWhere} AND a.entity_id = ${String(orderId)} ORDER BY a.id`)
  ).rows as { id: number; after: Record<string, unknown> | string | null; created_at: Date | string; user_name: string | null }[];
  return rows.map((r) => {
    const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after ?? {}) as Record<string, unknown>;
    return { id: Number(r.id), cents: Number(a.cents ?? 0), method: String(a.method ?? ""), methodName: a.methodName ? String(a.methodName) : null, reference: a.reference ? String(a.reference) : null, by: (a.by ? String(a.by) : null) ?? r.user_name, at: new Date(r.created_at) };
  });
}

/** How many payments recorded by hand wait for the Owner's review (all orders), for a dashboard number. */
export async function offlineAwaitingReviewCount(): Promise<number> {
  const r = (await db.execute(sql`SELECT count(*)::int AS n FROM audit_log a WHERE ${waitingWhere}`)).rows[0] as { n: number } | undefined;
  return Number(r?.n ?? 0);
}

/** The Owner's Mark Checked: logged with who and when. Never moves money or changes the order. */
export async function markOfflineChecked(orderId: number, recordedId: number, by: { userId: number | null; name: string; role: string }): Promise<{ ok: boolean; message: string }> {
  if (by.role !== "owner") return { ok: false, message: "Only the Owner can mark a payment as checked." };
  const [rec] = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.id, recordedId), eq(schema.auditLog.action, "order.payment_recorded"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .limit(1);
  if (!rec || (rec.after as Record<string, unknown> | null)?.awaitingReview !== true) return { ok: false, message: "That payment is not waiting for review." };
  const [done] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.offline_review_checked"), eq(schema.auditLog.entityId, String(orderId)), sql`${schema.auditLog.after}->>'recordedId' = ${String(recordedId)}`))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if (done) return { ok: true, message: "Already checked." };
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.offline_review_checked", entityType: "order", entityId: String(orderId), after: { recordedId: String(recordedId), by: by.name, at: new Date().toISOString() } });
  return { ok: true, message: "Marked checked." };
}
