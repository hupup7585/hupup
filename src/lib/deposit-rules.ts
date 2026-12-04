/**
 * Item 46 (new plan, Abraham, Dec 2, 2026): a deposit confirms the order; the rest is due by a chosen day.
 *  - depositOn: "no" (as today: an order is confirmed when it is paid as today) or "yes".
 *  - depositKind: "percent" or "amount"; depositValue: the percent (1 to 100) or the amount in cents.
 *  - depositBalanceDaysBefore: the rest is due this many days before the delivery day (0 = on the day).
 * The amount is never more than the order total and never less than one cent.
 * Books request B-20 (Dec 3, 2026): connected to the payment path. A deposit is asked for only while depositOn is "yes"
 * AND the deposit words for customers are approved (depositActive); otherwise every payment works exactly as today.
 */
import { cleanWords } from "@/lib/draft-words";
import { balanceDueCents } from "@/lib/balance-due";

export const DEPOSIT_CONNECTED = true;
type St = Record<string, unknown> | null | undefined;
export type DepositRule = { on: boolean; kind: "percent" | "amount" | "perItem"; value: number; balanceDaysBefore: number };

export function depositRule(st: St): DepositRule {
  const on = String(st?.depositOn ?? "no") === "yes";
  // Payments A57 (Dec 3, 2026): "perItem" = each item's own deposit (Catalog item deposit), summed on the order
  const k = String(st?.depositKind ?? "percent");
  const kind = k === "amount" ? "amount" : k === "perItem" ? "perItem" : "percent";
  const raw = Number(String(st?.depositValue ?? "").trim());
  const value = Number.isInteger(raw) && raw > 0 ? (kind === "percent" ? Math.min(100, raw) : Math.min(100_000_00, raw)) : kind === "percent" ? 50 : 50_00;
  const d = Number(String(st?.depositBalanceDaysBefore ?? "0").trim());
  return { on, kind, value, balanceDaysBefore: Number.isInteger(d) && d >= 0 && d <= 60 ? d : 0 };
}

/** The deposit for an order total (cents), or null when deposits are off (pay as today). */
export function depositFor(totalCents: number, st: St): number | null {
  const r = depositRule(st);
  if (!r.on || totalCents <= 0) return null;
  if (r.kind === "perItem") return null; // needs the order's items: perItemDeposit (the payment link asks the balance, as today)
  const cents = r.kind === "percent" ? Math.round((totalCents * r.value) / 100) : r.value;
  return Math.max(1, Math.min(totalCents, cents));
}

/** The day the rest is due (YYYY-MM-DD), from the delivery day. */
export function balanceDueDate(eventDate: string, st: St): string {
  const r = depositRule(st);
  return new Date(Date.parse(`${eventDate}T12:00:00Z`) - r.balanceDaysBefore * 86_400_000).toISOString().slice(0, 10);
}

/** The approved deposit words for customers (empty = none approved; a draft never counts). */
export const approvedDepositWords = (st: St): string => cleanWords(st?.depositWords);

/**
 * B-20: deposits are used only when connected, switched on, and the customer words are approved. Anything else = as
 * today (the full amount, a short payment needs attention).
 */
export function depositActive(st: St): boolean {
  return DEPOSIT_CONNECTED && depositRule(st).on && approvedDepositWords(st) !== "";
}

export const DEPOSIT_WORDS_REFUSAL =
  "A deposit cannot be turned on yet: the deposit words for customers are not approved. Approve them below first, then turn the deposit on. Nothing changed.";

/** The refusal for turning depositOn to this value, or null when it may be saved (B-20, like pay-link-reopen-guard). */
export function depositOnRefusal(value: unknown, approvedWords: unknown): string | null {
  const on = value === true || String(value ?? "") === "yes" || String(value ?? "") === "true";
  return on && !cleanWords(approvedWords) ? DEPOSIT_WORDS_REFUSAL : null;
}

type PlanDay = { total: number; paid: number; due: number; /** A61: the Owner's own deposit for this order */ override?: number | null };

/**
 * B-20: the deposit for the days paid together (one day, or every day of a payment group still waiting). Percent: each
 * day's own percent. A set amount: the amount once for the whole booking, split over the days by their totals. Each day's
 * `threshold` is the total paid on it that confirms it; `need` is what is still missing for that (never more than its
 * balance). Null when deposits are not active, nothing is due, or the deposit is already reached (pay as today).
 */
/**
 * A set-amount deposit D split over the days by their totals, adding up to exactly D (largest remainder, never more
 * than a day's total). Each day with a total gets at least 1 cent while D allows it, so every paid day is confirmed
 * at its own deposit. Audit fix (Dec 3, 2026): the earlier rounding could add up to one cent more or less than D.
 */
export const DEPOSIT_SPLIT_RULES = ["firstDay", "largestRemainder"] as const;
export function splitSetDeposit(D: number, totals: number[], rule: string = "firstDay"): number[] {
  const live = totals.map((t) => Math.max(0, t));
  const T = live.reduce((n, t) => n + t, 0);
  if (T <= 0 || D <= 0) return live.map(() => 0);
  const want = Math.min(D, T);
  const raw = live.map((t) => (want * t) / T);
  const out = raw.map((r) => Math.floor(r));
  let left = want - out.reduce((n, x) => n + x, 0);
  // Books' recommendation (Dec 3, 2026), the default: the leftover cents go on the first day (as booking tax rounding);
  // "largestRemainder" (Admin choice): to the days with the largest parts of a cent. Either way never above a day's total.
  const order = rule === "largestRemainder" ? raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i) : live.map((_, i) => ({ i, f: 0 }));
  if (rule !== "largestRemainder") {
    for (const { i } of order) {
      if (left <= 0) break;
      const add = Math.min(left, live[i] - out[i]);
      out[i] += add;
      left -= add;
    }
  }
  for (const { i } of order) {
    if (left <= 0) break;
    if (out[i] < live[i]) (out[i]++, left--);
  }
  // a day with a total but a zero share takes 1 cent from the largest share (only while that leaves it at least 1)
  for (let i = 0; i < out.length; i++) {
    if (live[i] > 0 && out[i] === 0) {
      const j = out.reduce((b, x, k) => (x > out[b] ? k : b), 0);
      if (out[j] > 1) (out[j]--, out[i]++);
    }
  }
  return out;
}

export function depositPlan(days: PlanDay[], st: St): { thresholds: number[]; needs: number[]; needCents: number } | null {
  if (!depositActive(st) || !days.length) return null;
  const T = days.reduce((n, d) => n + Math.max(0, d.total), 0);
  if (T <= 0) return null;
  const r = depositRule(st);
  // Payments A61 (depositPerOrderOn, Off = as today): an order with the Owner's own deposit uses it instead
  const perOrder = st?.depositPerOrderOn === true || st?.depositPerOrderOn === "true";
  const own = (d: PlanDay) => (perOrder && d.override != null && d.override >= 1 ? Math.min(Math.max(0, d.total), d.override) : null);
  // A57: a per-item deposit is reached by payments as markPaid counts them; the link asks the balance (unless every
  // day has the Owner's own deposit, which the link then asks for)
  if (r.kind === "perItem" && !days.every((d) => own(d) !== null)) return null;
  let thresholds: number[];
  if (r.kind === "perItem") thresholds = days.map((d) => own(d)!);
  else if (r.kind === "percent") thresholds = days.map((d) => (d.total > 0 ? depositFor(d.total, st)! : 0));
  else {
    thresholds = splitSetDeposit(depositFor(T, st)!, days.map((d) => d.total), String(st?.depositSplitRule ?? "firstDay"));
  }
  thresholds = thresholds.map((t, i) => own(days[i]) ?? t);
  const needs = days.map((d, i) => Math.max(0, Math.min(d.due, thresholds[i] - d.paid)));
  const needCents = needs.reduce((n, x) => n + x, 0);
  const due = days.reduce((n, d) => n + Math.max(0, d.due), 0);
  if (needCents <= 0 || due <= 0 || needCents >= due) return null;
  return { thresholds, needs, needCents };
}

type LinkDay = { order: { status: string; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null; depositOverrideCents?: number | null } };
/** A day for depositPlan: paid as markPaid counts it, due as the link and markGroupPaid count it (balanceDueCents). */
export const planDay = (o: LinkDay["order"]): PlanDay => ({ total: o.totalCents ?? o.subtotalCents, paid: o.paidCents, due: Math.max(0, balanceDueCents(o)), override: o.depositOverrideCents ?? null });
const dayOf = (d: LinkDay): PlanDay => planDay(d.order);

/**
 * B-20: what a payment link (pay page, Stripe backup) charges. Deposits active: the deposit still missing on the days
 * waiting for payment; else (and always when depositOn is "no") the amount due, exactly as today. The server decides it.
 */
export function linkChargeCents(days: LinkDay[], due: number, st: St): number {
  if (due <= 0) return due;
  const plan = depositPlan(days.filter((d) => d.order.status === "PENDING_PAYMENT").map(dayOf).filter((d) => d.due > 0), st);
  return plan ? Math.min(due, plan.needCents) : due;
}

/** B-20: Charge Card Now's offered amount for one order: the deposit still missing, or the balance due (today). */
export function cardOfferCents(order: LinkDay["order"], due: number, st: St): number {
  if (due <= 0 || !["PENDING_PAYMENT", "ON_HOLD"].includes(order.status)) return due;
  const plan = depositPlan([dayOf({ order })], st);
  return plan ? Math.min(due, plan.needCents) : due;
}

/** A due day written out for customers and staff ("Thursday, January 7, 2027"). */
export function writtenDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * B-20: the Owner's approved deposit words with {deposit}, {balance} and {date} filled in, or null when none are
 * approved (then the customer is shown nothing new).
 */
export function depositWordsText(st: St, v: { depositCents: number; balanceCents: number; dueDate: string }): string | null {
  const w = approvedDepositWords(st);
  if (!w) return null;
  const m = (c: number) => `$${(c / 100).toFixed(2)}`;
  return w.replace(/\{deposit\}/g, m(v.depositCents)).replace(/\{balance\}/g, m(v.balanceCents)).replace(/\{date\}/g, writtenDay(v.dueDate));
}

/**
 * Payments A57 (Dec 3, 2026): the deposit for one order with depositKind "perItem": each line's quantity times its
 * item's own deposit (Catalog, products.deposit_cents; an item with none adds nothing), never more than what is owed.
 * Null when no item has a deposit (the order is paid as today).
 */
export async function perItemDeposit(orderId: number, owedCents: number): Promise<number | null> {
  const { db } = await import("@/lib/db");
  const { sql } = await import("drizzle-orm");
  const r = (await db.execute(sql`SELECT COALESCE(SUM(oi.qty * p.deposit_cents), 0)::int AS c FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId} AND p.deposit_cents > 0`)).rows[0] as { c?: number } | undefined;
  const c = Number(r?.c ?? 0);
  if (c <= 0 || owedCents <= 0) return null;
  return Math.max(1, Math.min(owedCents, c));
}

/** A57: saves an item's own deposit (cents; 0 = none). Owner only (checked by the caller); logged. */
export async function setItemDeposit(productId: number, cents: number, by: { userId: number | null; name: string }): Promise<{ ok: boolean; message: string }> {
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [p] = await db.select({ id: schema.products.id, name: schema.products.name, was: schema.products.depositCents }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p) return { ok: false, message: "Item not found." };
  await db.update(schema.products).set({ depositCents: cents > 0 ? cents : null }).where(eq(schema.products.id, productId));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "product.deposit", entityType: "product", entityId: String(productId), before: { cents: p.was }, after: { cents: cents > 0 ? cents : null, by: by.name } });
  return { ok: true, message: cents > 0 ? `${p.name}: deposit $${(cents / 100).toFixed(2)} each.` : `${p.name}: no deposit of its own.` };
}
