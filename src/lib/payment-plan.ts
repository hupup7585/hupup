import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { balanceDueCents } from "@/lib/balance-due";

const formatMoney = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * NEW PLAN Phase 1 (Payments), payment plans in parts (installments). Open question for Abraham: whether to offer them,
 * and to whom. Built around it, Off and Owner only:
 * - Admin switch paymentPlanOn, Off (today): no plan box, no plan used anywhere.
 * - On: the Owner types the parts on the order page, one per line ("2026-12-10 = 150.00"); they must add up to the
 *   order total. Payments recorded on the order cover the parts in date order. Saved as an activity log row (the newest
 *   row wins; an empty plan clears it), so no database change.
 * - Payment reminder emails (when they are on and approved) count the next part's date and amount as the due day and
 *   balance. Nothing here charges a card, records a payment, or changes an order's total or status.
 */
export type PlanPart = { date: string; cents: number };
export type PartStatus = PlanPart & { paidCents: number; leftCents: number };
type St = Record<string, unknown> | null | undefined;

export const PLAN_MAX_PARTS = 12;
export const paymentPlanOn = (st: St): boolean => st?.paymentPlanOn === true || String(st?.paymentPlanOn ?? "") === "true";

const realDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

/** "2026-12-10 = 150.00" per line (or "2026-12-10 150"). Empty text = no plan. */
export function parsePlan(text: string): { parts: PlanPart[] } | { error: string } {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parts: PlanPart[] = [];
  for (const l of lines) {
    const m = /^(\d{4}-\d{2}-\d{2})\s*(?:=|:)?\s*\$?\s*(\d{1,7}(?:\.\d{1,2})?)$/.exec(l.replace(/,/g, ""));
    if (!m || !realDate(m[1])) return { error: `This line is not a date and an amount, like 2026-12-10 = 150.00: ${l.slice(0, 60)}` };
    const cents = Math.round(Number(m[2]) * 100);
    if (cents <= 0) return { error: `Each part must be more than $0.00: ${l.slice(0, 60)}` };
    parts.push({ date: m[1], cents });
  }
  if (parts.length > PLAN_MAX_PARTS) return { error: `At most ${PLAN_MAX_PARTS} parts.` };
  for (let i = 1; i < parts.length; i++) if (parts[i].date <= parts[i - 1].date) return { error: "Put the parts in date order, one per day." };
  if (parts.length === 1) return { error: "A plan needs at least two parts." };
  return { parts };
}

export const planSum = (parts: PlanPart[]) => parts.reduce((n, p) => n + p.cents, 0);

/** Why the plan cannot be used for this order total (null = fine). */
export function planProblem(parts: PlanPart[], totalCents: number): string | null {
  if (!parts.length) return null;
  if (planSum(parts) !== totalCents) return `The parts add up to ${formatMoney(planSum(parts))}, and the order total is ${formatMoney(totalCents)}. Change the parts so they match.`;
  return null;
}

/** Each part with what is paid of it (payments cover the parts in date order). */
export function partsStatus(parts: PlanPart[], paidCents: number): PartStatus[] {
  let left = Math.max(0, paidCents);
  return parts.map((p) => {
    const paid = Math.min(p.cents, left);
    left -= paid;
    return { ...p, paidCents: paid, leftCents: p.cents - paid };
  });
}

/** The first part not fully paid, or null. */
export function nextPart(parts: PlanPart[], paidCents: number): PartStatus | null {
  return partsStatus(parts, paidCents).find((p) => p.leftCents > 0) ?? null;
}

/** The saved plan for an order (empty = none). */
export async function planFor(orderId: number): Promise<PlanPart[]> {
  const [r] = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.payment_plan"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  const parts = ((r?.after ?? {}) as { parts?: unknown }).parts;
  return Array.isArray(parts) ? parts.filter((p): p is PlanPart => !!p && typeof (p as PlanPart).date === "string" && Number.isInteger((p as PlanPart).cents)) : [];
}

/**
 * The plan's next part for reminders: { dueDay, cents } while the switch is on, a valid plan matches the order total and
 * a part is still open; null = use the usual due day and balance (today).
 */
type PlanOrder = { id: number; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null };
/** The order total a plan must add up to, and what is paid toward it (a refund added back to the balance is owed again). */
export const planTotal = (o: PlanOrder) => o.totalCents ?? o.subtotalCents;
export const planPaid = (o: PlanOrder) => planTotal(o) - balanceDueCents(o);

export async function planDue(st: St, o: PlanOrder): Promise<{ dueDay: string; cents: number } | null> {
  if (!paymentPlanOn(st)) return null;
  const parts = await planFor(o.id);
  if (!parts.length || planProblem(parts, planTotal(o))) return null;
  const n = nextPart(parts, planPaid(o));
  return n ? { dueDay: n.date, cents: n.leftCents } : null;
}

/**
 * Question (c) for Abraham (Dec 3, 2026), built Off: "Payment Plan: Payment Link Takes the Next Part"
 * (paymentPlanLinkPart, and paymentPlanOn). On: the link of a one-day order with a valid plan asks for the next part
 * still open; the first part paid confirms the order when the payment is recorded, like a deposit. Off: null everywhere (today).
 */
export const planLinkOn = (st: St): boolean => paymentPlanOn(st) && (st?.paymentPlanLinkPart === true || String(st?.paymentPlanLinkPart ?? "") === "true");
export const PLAN_PART_CONFIRMED = "order.plan_part_confirmed";

/** The next part the link asks for on this order, or null (switch Off, no valid plan, nothing open). */
export async function planLinkPart(st: St, o: PlanOrder): Promise<{ cents: number; date: string; firstCents: number } | null> {
  if (!planLinkOn(st)) return null;
  const parts = await planFor(o.id);
  if (!parts.length || planProblem(parts, planTotal(o))) return null;
  const n = nextPart(parts, planPaid(o));
  return n ? { cents: Math.min(n.leftCents, balanceDueCents(o)), date: n.date, firstCents: parts[0].cents } : null;
}

/** Save (or clear, with empty text) the plan: Owner only (checked by the caller too), only while the switch is on. */
export async function savePlan(orderId: number, text: string, by: { userId: number | null; role: string }, st: St): Promise<{ ok: boolean; message: string }> {
  if (!paymentPlanOn(st)) return { ok: false, message: "Payment plans are off (All Settings, Payments). Nothing was saved." };
  if (by.role !== "owner") return { ok: false, message: "Only the Owner can set a payment plan." };
  const parsed = parsePlan(text);
  if ("error" in parsed) return { ok: false, message: parsed.error };
  const [o] = await db.select({ id: schema.orders.id, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found" };
  if (parsed.parts.length && o.status === "CANCELLED") return { ok: false, message: "This order is cancelled. Nothing was saved." };
  const problem = planProblem(parsed.parts, o.totalCents ?? o.subtotalCents);
  if (problem) return { ok: false, message: problem };
  const before = await planFor(orderId);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.payment_plan", entityType: "order", entityId: String(orderId), before: { parts: before }, after: { parts: parsed.parts, charged: false } });
  return { ok: true, message: parsed.parts.length ? `Payment plan saved: ${parsed.parts.length} parts. Nothing was charged.` : "Payment plan removed." };
}

/** The plan as text for the edit box. */
export const planText = (parts: PlanPart[]) => parts.map((p) => `${p.date} = ${(p.cents / 100).toFixed(2)}`).join("\n");
