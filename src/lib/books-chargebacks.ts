import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, recordAutoMoneyOut } from "@/lib/books";
import { todayISO } from "@/lib/dates";

/**
 * Books deep check B-34 (Dec 3, 2026): card chargebacks (disputes) in the books. Sola chargebacks are added by hand
 * (Money out, Refunds, Add a Chargeback); Stripe disputes come from Stripe's notice by themselves. Open and won book
 * nothing. Lost books the money out once: a "Chargeback" refund entry (with its share of the sales tax) and, for a
 * chargeback added by hand, its fee as a card fee (Stripe's dispute fee is already booked from Stripe's fee lines).
 */
export type Chargeback = typeof schema.bookChargebacks.$inferSelect;
export const CHARGEBACK_STATUS = { open: "Open", won: "Won", lost: "Lost" } as const;
export type ChargebackStatus = keyof typeof CHARGEBACK_STATUS;
const PROVIDERS = ["sola", "stripe", "other"] as const;

/** Stripe's dispute status in our three words. */
export function stripeDisputeStatus(s: string): ChargebackStatus {
  return s === "lost" ? "lost" : s === "won" || s === "warning_closed" ? "won" : "open";
}

async function bookLost(cb: Chargeback) {
  if (cb.bookedAt) return;
  // once: the row is marked booked first (a second notice at the same moment finds it marked)
  const [mine] = await db.update(schema.bookChargebacks).set({ bookedAt: new Date(), updatedAt: new Date() }).where(sql`${schema.bookChargebacks.id} = ${cb.id} AND ${schema.bookChargebacks.bookedAt} IS NULL`).returning();
  if (!mine) return;
  const { refundTaxShare } = await import("@/lib/refunds");
  const taxCents = cb.orderId ? await refundTaxShare(cb.orderId, cb.amountCents) : 0;
  const method = cb.provider === "other" ? "other" : cb.provider;
  const label = cb.provider === "stripe" ? "Stripe" : cb.provider === "sola" ? "Sola" : "Card";
  await recordAutoMoneyOut({ kind: "refund", amountCents: cb.amountCents, taxCents, category: "Chargeback", method, orderId: cb.orderId, ref: `chargeback:${cb.id}`, notes: `${label} chargeback lost${cb.reason ? ` (${cb.reason})` : ""}` });
  if (cb.feeCents > 0 && cb.provider !== "stripe") await recordAutoMoneyOut({ kind: "processor_fee", amountCents: cb.feeCents, category: "Chargeback fees", method, orderId: cb.orderId, ref: `chargeback-fee:${cb.id}`, notes: `${label} chargeback fee` });
}

export async function addChargeback(x: { provider: string; orderId?: number | null; amountCents: number; feeCents?: number; disputeDate?: string; reason?: string | null; status?: string }, userId: number | null) {
  if (!(PROVIDERS as readonly string[]).includes(x.provider)) throw new BooksError("Choose the card company.");
  if (!Number.isInteger(x.amountCents) || x.amountCents <= 0) throw new BooksError("Enter the amount taken back.");
  const fee = x.feeCents ?? 0;
  if (!Number.isInteger(fee) || fee < 0) throw new BooksError("Check the fee.");
  const status = (x.status && Object.prototype.hasOwnProperty.call(CHARGEBACK_STATUS, x.status) ? x.status : "open") as ChargebackStatus;
  const date = x.disputeDate || todayISO();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BooksError("Enter the date.");
  if (x.orderId) {
    const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, x.orderId));
    if (!o) throw new BooksError("No booking with that number.");
  }
  const [cb] = await db.insert(schema.bookChargebacks).values({ provider: x.provider, orderId: x.orderId ?? null, amountCents: x.amountCents, feeCents: fee, disputeDate: date, reason: x.reason?.trim().slice(0, 200) || null, status, createdBy: userId }).returning();
  await db.insert(schema.auditLog).values({ userId, action: "books.chargeback_added", entityType: "book_chargeback", entityId: String(cb.id), after: { ...x, status } });
  if (status === "lost") await bookLost(cb);
  return cb;
}

export async function setChargebackStatus(id: number, status: string, userId: number | null) {
  if (!Object.prototype.hasOwnProperty.call(CHARGEBACK_STATUS, status)) throw new BooksError("Choose Open, Won or Lost.");
  const [cb] = await db.select().from(schema.bookChargebacks).where(eq(schema.bookChargebacks.id, id));
  if (!cb) throw new BooksError("Chargeback not found.");
  if (cb.bookedAt && status !== "lost") throw new BooksError("This chargeback was booked as lost. If the money came back, enter it as income, or fix the entry with a correction.");
  const [row] = await db.update(schema.bookChargebacks).set({ status, updatedAt: new Date() }).where(eq(schema.bookChargebacks.id, id)).returning();
  await db.insert(schema.auditLog).values({ userId, action: "books.chargeback_status", entityType: "book_chargeback", entityId: String(id), after: { from: cb.status, to: status } });
  if (status === "lost") await bookLost(row);
  return row;
}

/** From Stripe's dispute notice: the chargeback follows Stripe's status, and a lost one is booked once. */
export async function syncStripeDispute(d: { id: string; amount: number; reason?: string | null; status: string; created?: number }, orderId: number | null) {
  const status = stripeDisputeStatus(d.status);
  const date = d.created ? new Date(d.created * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : todayISO();
  const [cb] = await db
    .insert(schema.bookChargebacks)
    .values({ provider: "stripe", orderId, amountCents: d.amount, disputeDate: date, reason: d.reason?.replace(/_/g, " ") ?? null, status, stripeDisputeId: d.id })
    .onConflictDoUpdate({ target: schema.bookChargebacks.stripeDisputeId, set: { status: sql`CASE WHEN ${schema.bookChargebacks.bookedAt} IS NULL THEN ${status} ELSE ${schema.bookChargebacks.status} END`, amountCents: sql`CASE WHEN ${schema.bookChargebacks.bookedAt} IS NULL THEN ${d.amount} ELSE ${schema.bookChargebacks.amountCents} END`, updatedAt: new Date() } })
    .returning();
  if (cb.status === "lost") await bookLost(cb);
  return cb;
}

export async function listChargebacks() {
  return db.select().from(schema.bookChargebacks).orderBy(desc(schema.bookChargebacks.disputeDate), desc(schema.bookChargebacks.id));
}
