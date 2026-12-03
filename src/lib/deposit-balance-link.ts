/**
 * Books request B-20, the gap after a deposit (Dec 3, 2026): a deposit confirms the order with a balance still due, and
 * the payment link only takes payment for a day still waiting for it, so the balance could not be paid by the link.
 *
 * Admin switch depositBalanceByLink (Off = today exactly). On, and deposits active (depositActive: depositOn "yes" and
 * approved deposit words): a booking whose every day is confirmed after a deposit (no day still waiting, on hold or
 * needing attention) and that still owes money can pay that balance on its payment link. The server works out the
 * amount (never the page), the customer goes to Sola's card page as today, and Sola's signed notice records it with
 * markPaid (status stays CONFIRMED). No hold: the items are already booked.
 *
 * Customer words: nothing new goes live. The pay page shows only its existing lines (heading, the day lines, Paid So
 * Far, Total Due, the pay button). The line explaining the balance comes only from the approved balance words
 * (DRAFT_WORDS.depositBalance); while they are empty nothing new is shown.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { balanceDueCents } from "@/lib/balance-due";
import { depositActive, writtenDay } from "@/lib/deposit-rules";
import { cleanWords } from "@/lib/draft-words";

type St = Record<string, unknown> | null | undefined;
type Day = { order: { id: number; status: string; eventDate: string; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null } };

/** The audit action written when a balance card page is built; the Sola notice uses it to split a group's payment. */
export const BALANCE_LINK_STARTED = "order.balance_link_started";

/** Days of a booking that still wait for something: while any is there, the link works exactly as today. */
const NOT_SETTLED = ["PENDING_PAYMENT", "HOLD", "ON_HOLD", "NEEDS_ATTENTION", "HOLD_EXPIRED"];

export const balanceByLinkOn = (st: St): boolean => st?.depositBalanceByLink === true && depositActive(st);

/**
 * The balance the payment link may take now, or null (switch Off, deposits not active, a day still waiting, or nothing
 * due). Only confirmed days whose deposit was paid (order.deposit_confirmed) and that still owe money count.
 */
export async function linkBalance(orders: Day[], st: St): Promise<{ cents: number; orderIds: number[]; dueDate: string } | null> {
  const PP = await import("@/lib/payment-plan");
  const byDeposit = balanceByLinkOn(st);
  const byPlan = PP.planLinkOn(st) && orders.length === 1; // question (c), built Off
  if ((!byDeposit && !byPlan) || !orders.length) return null;
  if (orders.some((d) => NOT_SETTLED.includes(d.order.status))) return null;
  const owing = orders.filter((d) => d.order.status === "CONFIRMED" && balanceDueCents(d.order) > 0);
  if (!owing.length) return null;
  const rows = await db
    .select({ id: schema.auditLog.entityId })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, [...(byDeposit ? ["order.deposit_confirmed"] : []), ...(byPlan ? [PP.PLAN_PART_CONFIRMED] : [])]), eq(schema.auditLog.entityType, "order"), inArray(schema.auditLog.entityId, owing.map((d) => String(d.order.id)))));
  const deposited = new Set(rows.map((r) => r.id));
  const days = owing.filter((d) => deposited.has(String(d.order.id)));
  const cents = days.reduce((n, d) => n + balanceDueCents(d.order), 0);
  if (!days.length || cents <= 0) return null;
  // question (c), built Off: a plan order confirmed at its first part pays its next part on the link
  const part = byPlan && days.length === 1 ? await PP.planLinkPart(st, days[0].order) : null;
  if (part) return { cents: Math.min(cents, part.cents), orderIds: [days[0].order.id], dueDate: part.date };
  const { balanceDueDate } = await import("@/lib/deposit-rules");
  const dueDate = balanceDueDate([...days].map((d) => d.order.eventDate).sort()[0], st);
  return { cents, orderIds: days.map((d) => d.order.id), dueDate };
}

/** Written when the balance card page is built (pay page or pay button), so the notice knows which days it pays. */
export async function recordBalanceLinkStart(orderId: number, cents: number, orderIds: number[]) {
  await db.insert(schema.auditLog).values({ action: BALANCE_LINK_STARTED, entityType: "order", entityId: String(orderId), after: { cents, orderIds } });
}

/** A balance card page for exactly this amount was built on this order in the last 7 days. */
export async function balanceLinkStarted(orderId: number, cents: number): Promise<boolean> {
  const r = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, BALANCE_LINK_STARTED), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), sql`(${schema.auditLog.after}->>'cents')::int = ${cents}`, sql`${schema.auditLog.createdAt} > now() - interval '7 days'`))
    .limit(1);
  return r.length > 0;
}

/** The approved balance words with {paid}, {balance} and {date} filled in, or null when none are approved (nothing new shown). */
export function balanceWordsText(st: St, v: { paidCents: number; balanceCents: number; dueDate: string }): string | null {
  const w = cleanWords(st?.depositBalanceWords);
  if (!w) return null;
  const m = (c: number) => `$${(c / 100).toFixed(2)}`;
  return w.replace(/\{paid\}/g, m(v.paidCents)).replace(/\{balance\}/g, m(v.balanceCents)).replace(/\{date\}/g, writtenDay(v.dueDate));
}
