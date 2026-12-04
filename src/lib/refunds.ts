import { and, asc, desc, eq, isNull, like, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";
import { orderNumber } from "@/lib/orders";
import { recordAutoMoneyOut } from "@/lib/books";
import { StripeError, stripeApi, stripeKey } from "@/lib/stripe";
import { orderPath } from "@/lib/order-path";
import type { RefundBalanceMode } from "@/lib/balance-due";

/**
 * Refunds from Admin (Abraham, Nov 13, 2026). Owner only. Stripe phone payments (STRIPE_REFUNDS_KEY, by the saved
 * Stripe payment ID) and Sola website payments (SOLA_API_KEY, cc:refund by the saved transaction ref). Each refund is
 * its own dated entry; the original payment is never edited or deleted. Sandbox only until Abraham approves live
 * refunds (LIVE_REFUNDS_APPROVED). A failed refund shows the reason in plain words and emails Abraham.
 */
export const LIVE_REFUNDS_APPROVED = false; // the starting value of the Owner setting liveRefundsOn (Bookkeeping > Settings)

/** Admin handoff Phase 2: live refunds are an Owner setting now (off until Abraham turns it on, with the safety check). */
/** PA-15: who may make a live refund. "owner": only the Owner (the Owner's own sign-in has no staff row). */
export async function liveRefundAllowed(userId: number | null): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  if (((await getSettings()) as unknown as Record<string, unknown>).liveRefundsWho !== "owner" || userId === null) return true;
  const [u] = await db.select({ role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  return u?.role === "owner";
}

/**
 * Phase plan item 4 (Website-First p7): above this many cents a refund is the Owner's own (Admin "Refunds Above This
 * Amount: Owner Only", in dollars; empty = no amount limit, today). null = no limit.
 */
export function refundOwnerAboveCents(s: Record<string, unknown> | null | undefined): number | null {
  const v = String(s?.refundOwnerAboveDollars ?? "").trim();
  if (!v || !/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

/**
 * The refusal for a refund by someone who is not the Owner that takes the order's refunds above the Owner's amount, or
 * null (allowed). Audit (Dec 3, 2026): counted per order (this refund plus every refund on the order that did not fail),
 * so a large refund cannot be split into smaller ones under the amount. `excludeId`: this refund's own reserved row.
 */
export async function refundAboveLimitRefusal(amountCents: number, userId: number | null, orderId?: number, excludeId?: number): Promise<string | null> {
  const { getSettings } = await import("@/lib/settings");
  const limit = refundOwnerAboveCents((await getSettings()) as unknown as Record<string, unknown>);
  if (limit === null || userId === null) return null;
  const before = orderId === undefined ? 0 : Number(((await db.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM order_refunds WHERE order_id = ${orderId} AND status <> 'failed' AND id <> ${excludeId ?? -1}`)).rows[0] as { c?: number } | undefined)?.c ?? 0);
  if (amountCents + before <= limit) return null;
  const [u] = await db.select({ role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (u?.role === "owner") return null;
  return before > 0
    ? `Refunds above ${money(limit)} on one order are for the Owner only (Admin setting); ${money(before)} was already refunded on this order. Nothing was refunded.`
    : `Refunds above ${money(limit)} are for the Owner only (Admin setting). Nothing was refunded.`;
}

export async function liveRefundsOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as { liveRefundsOn?: unknown };
  return s.liveRefundsOn === true || s.liveRefundsOn === "true";
}

export type CardProvider = "stripe" | "sola";
export type Provider = CardProvider | "cash" | "check";
type Ord = typeof schema.orders.$inferSelect;
const money = (c: number) => `$${(c / 100).toFixed(2)}`;

export class RefundError extends Error {}

export function refundStatus(o: { paidCents: number; refundedCents: number }): "Refunded" | "Partly refunded" | null {
  if (!o.refundedCents) return null;
  return o.refundedCents >= o.paidCents ? "Refunded" : "Partly refunded";
}

async function orderById(id: number): Promise<Ord | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
  return o ?? null;
}

/** The payment to refund: Stripe payment ID or Sola transaction ref (the first order of a group holds it). */
export async function paymentRef(o: Ord): Promise<{ provider: CardProvider; ref: string } | null> {
  const lead = !o.stripePaymentId && !o.solaRefNum && o.paymentGroupId ? await orderById(o.paymentGroupId) : null;
  const src = lead ?? o;
  if (o.paymentMethod === "stripe" && src.stripePaymentId) return { provider: "stripe", ref: src.stripePaymentId };
  if ((o.paymentMethod === "sola" || o.paymentMethod === "sola_phonepay" || o.paymentMethod === "sola_phonepay_custom") && src.solaRefNum && !src.solaRefNum.startsWith("invoice-"))
    return { provider: "sola", ref: src.solaRefNum };
  // Deep check Nov 29 14:58 V16 (T10 group half): a payment recorded on the booking's invoice (a check, or "invoice-..."
  // as its reference) replaced the order's last way and reference, which hid the Refund box or asked Sola to refund a
  // reference it never issued. The latest card payment booked for this day (or its group's first day) is used instead.
  const ids = [...new Set([o.id, o.paymentGroupId].filter((x): x is number => typeof x === "number"))];
  const [row] = (
    await db.execute(
      sql`SELECT ref FROM book_entries WHERE order_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND kind = 'income' AND source = 'auto' AND ref IS NOT NULL AND ref NOT LIKE 'invoice-%' ORDER BY id DESC LIMIT 1`,
    )
  ).rows as { ref: string }[];
  if (row?.ref) return { provider: /^(pi|ch|py)_/.test(row.ref) ? "stripe" : "sola", ref: row.ref };
  return null;
}

export function refundable(o: Ord) {
  return Math.max(0, o.paidCents - o.refundedCents);
}

/**
 * Deep check Nov 29 03:00 T10: the card payment a refund goes to, and how much it can be. The order keeps only its LAST
 * payment's way and reference, so card then cash hid the refund, and cash $200 then card $100 offered $300 on the $100
 * charge. For a booking on its own (not a payment group), the card payments booked by the order (each with its Sola or
 * Stripe reference) decide: the latest card payment, at most its own amount and never more than the card money still
 * not refunded. A payment group, or an order with no such entries, works as before.
 */
export async function cardRefundTarget(o: Ord, exec: Pick<typeof db, "execute"> = db): Promise<{ provider: CardProvider; ref: string; leftCents: number } | null> {
  const charges = await cardChargesLeft(o, exec);
  if (!charges) return null;
  if (!charges.length) return null;
  const pick = [...charges].reverse().find((c) => c.leftCents > 0);
  return pick ?? { ...charges[charges.length - 1], leftCents: 0 };
}

/**
 * Every card charge of the order with the money still not refunded on it, oldest first (the allocation cardRefundTarget
 * has always used). A payment group, or an order with no card entries in the books: its one payment, as before. Null:
 * no card payment at all. Decision (Abraham, Nov 30, 2026, 10:05 PM ET, "cancel asks to refund"): the cancel question
 * offers each card its own amount.
 */
export async function cardChargesLeft(o: Ord, exec: Pick<typeof db, "execute"> = db): Promise<{ provider: CardProvider; ref: string; leftCents: number }[] | null> {
  const old = async () => {
    const pay = await paymentRef(o);
    return pay ? [{ ...pay, leftCents: refundable(o) }] : null;
  };
  if (o.paymentGroupId) return old();
  const all = (
    await exec.execute(
      sql`SELECT kind, ref, amount_cents AS cents FROM book_entries WHERE order_id = ${o.id} AND source = 'auto' AND ((kind = 'income' AND ref IS NOT NULL AND ref NOT LIKE 'invoice-%') OR (kind = 'refund' AND COALESCE(method, '') NOT IN ('cash', 'check'))) ORDER BY id`,
    )
  ).rows as { kind: string; ref: string; cents: number }[];
  const rows = all.filter((r) => r.kind === "income");
  if (!rows.length) return old();
  // Deep check Nov 29 08:58 D8 (T10 completed): refunds already given are taken from the latest card payments first (the
  // order in which Admin refunds them), so the next refund goes to the latest charge that still has money on it, for at
  // most what is left on that charge (deposit $50 + balance $100, $100 refunded: the next one goes to the deposit).
  // Deep check Nov 30 06:00 A16: each refund in the books counts against the charges made BEFORE it (a $200 charge
  // refunded in full, then a new $200 charge: the next refund goes to the new charge; before, the refund was taken from
  // the new charge and Admin sent the refund to the old, already refunded one). Refunds not in the books (e.g. made in
  // Stripe's dashboard before Admin saw them) are taken from the latest charges, as before.
  const left = rows.map((r) => ({ ref: r.ref, left: Number(r.cents) }));
  let seen = 0;
  let booked = 0;
  for (const e of all) {
    if (e.kind === "income") {
      seen++;
      continue;
    }
    let amount = Number(e.cents);
    booked += amount;
    for (let i = seen - 1; i >= 0 && amount > 0; i--) {
      const used = Math.min(amount, left[i].left);
      left[i].left -= used;
      amount -= used;
    }
  }
  // Refund anytime (Nov 30, 2026, 10:50 PM): a cash or check refund is given back from that payment, never a card's
  const hand = Number(((await exec.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM order_refunds WHERE order_id = ${o.id} AND provider IN ('cash', 'check') AND status <> 'failed'`)).rows[0] as { c?: number } | undefined)?.c ?? 0);
  let given = Math.max(0, o.refundedCents - hand - booked);
  for (let i = left.length - 1; i >= 0; i--) {
    const used = Math.min(given, left[i].left);
    given -= used;
    left[i].left -= used;
  }
  // never more than the order's own money not refunded, taken from the latest charges first (as before)
  let cap = refundable(o);
  const out = left.map((l) => ({ provider: (/^(pi|ch|py)_/.test(l.ref) ? "stripe" : "sola") as CardProvider, ref: l.ref, leftCents: 0 }));
  for (let i = left.length - 1; i >= 0; i--) {
    out[i].leftCents = Math.max(0, Math.min(cap, left[i].left));
    cap -= out[i].leftCents;
  }
  return out;
}

/** "Refund $25.00 to card ending 1234? This cannot be undone." (Abraham's wording) */
export function refundQuestion(amountCents: number, last4: string | null) {
  return `Refund ${money(amountCents)} to ${last4 ? `card ending ${last4}` : "the card on file"}? This cannot be undone.`;
}

/** Is this the sandbox (test) setup? Live refunds wait for Abraham's OK. */
export function refundsSandbox(provider: CardProvider, env: Record<string, string | undefined> = process.env) {
  if (provider === "stripe") return /^(rk|sk)_test_/.test(env.STRIPE_REFUNDS_KEY ?? "");
  // Deep check 0600 M37 (Nov 27, 2026): on the live site the Sola "sandbox" setting is never trusted (it could let a
  // real refund through without the Live refunds switch); only test and preview sites use it
  return env.SOLA_REFUND_MODE === "sandbox" && env.VERCEL_ENV !== "production";
}

/** Records one refund on the order (and in the books as money out). Shared with refunds made in Stripe's dashboard. */
export async function applyRefund(o: Ord, input: { amountCents: number; refundId: string; provider: Provider; source: "admin" | "stripe_dashboard"; userId: number | null; status?: string; reservedId?: number }) {
  const [exists] = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.stripeRefundId, input.refundId)).limit(1);
  if (exists) return exists;
  const status = input.status ?? "succeeded";
  // Deep check 17:56 S25 (Nov 28, 2026): Stripe's refund notice can arrive before a refund sent from Admin saves its
  // id. Then the notice finishes Admin's own waiting row (same order, same amount, still "sending") instead of adding a
  // second row, so the waiting row never stays "sending" for 24 hours blocking the rest of the refund. It keeps who
  // sent it (Admin, the staff member).
  if (!input.reservedId && input.provider === "stripe" && input.source === "stripe_dashboard") {
    const [waiting] = await db
      .select()
      .from(schema.orderRefunds)
      .where(and(eq(schema.orderRefunds.orderId, o.id), eq(schema.orderRefunds.provider, "stripe"), eq(schema.orderRefunds.status, "sending"), eq(schema.orderRefunds.amountCents, input.amountCents), isNull(schema.orderRefunds.stripeRefundId), sql`${schema.orderRefunds.createdAt} > now() - interval '24 hours'`))
      .orderBy(asc(schema.orderRefunds.id))
      .limit(1);
    if (waiting) input = { ...input, reservedId: waiting.id, source: "admin", userId: waiting.userId };
  }
  const values = { orderId: o.id, amountCents: input.amountCents, stripeRefundId: input.refundId, status, source: input.source, provider: input.provider, userId: input.userId };
  // A refund sent from Admin already has its row (reserved before the card company was asked, deep check A7)
  // S25: a waiting row is finished once only (the first of Admin's save and Stripe's notice to fill in the refund id);
  // the other finds it done and counts nothing again
  const [row] = input.reservedId
    ? await db.update(schema.orderRefunds).set(values).where(and(eq(schema.orderRefunds.id, input.reservedId), isNull(schema.orderRefunds.stripeRefundId))).returning()
    : await db.insert(schema.orderRefunds).values(values).returning();
  if (!row) {
    const [done] = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.id, input.reservedId!)).limit(1);
    return done;
  }
  if (status === "succeeded" || status === "pending") {
    // Decision 88 / D17: a refund staff chose to add back to the balance due is owed again (Charge card now collects it)
    const dueAgain = row.balanceMode === "balance" ? input.amountCents : 0;
    await db.update(schema.orders).set({ refundedCents: sql`${schema.orders.refundedCents} + ${input.amountCents}`, refundDueAgainCents: sql`${schema.orders.refundDueAgainCents} + ${dueAgain}`, updatedAt: new Date() }).where(eq(schema.orders.id, o.id));
    // Deep check A4 (Nov 27, 2026): the refund gives back its share of the sales tax, so tax collected goes down.
    // Deep check 0600 M34: the part that gives back an overpayment (money paid above the total) is its own entry,
    // "Overpayment (refund due)", which is not a sale: taxable sales are never lowered by it.
    // Deep check Nov 30 11:58 B42: tax booked above the order's tax as it is now (Tax exempt ticked after payment) is
    // given back as tax (a "Refunds" entry with its tax), never as an overpayment that leaves the tax "collected"
    const over = Math.min(input.amountCents, Math.max(0, (await overpaidNow(o.id)) - (await taxBookedAbove(o.id))));
    const sale = input.amountCents - over;
    const who = `${input.provider === "stripe" ? "Stripe" : input.provider === "sola" ? "Sola" : input.provider === "cash" ? "Cash" : "Check"} refund, order #${orderNumber(o.id)}`;
    if (over > 0) await recordAutoMoneyOut({ kind: "refund", amountCents: over, category: "Overpayment (refund due)", method: input.provider, orderId: o.id, ref: `${input.refundId}:overpayment`, notes: `${who} (overpayment given back)` });
    if (sale > 0) await recordAutoMoneyOut({ kind: "refund", amountCents: sale, taxCents: await refundTaxShare(o.id, sale), category: "Refunds", method: input.provider, orderId: o.id, ref: input.refundId, notes: who });
  }
  await db.insert(schema.auditLog).values({ userId: input.userId, action: "payment.refunded", entityType: "order", entityId: String(o.id), after: { amountCents: input.amountCents, refundId: input.refundId, provider: input.provider, source: input.source, status, balanceMode: row.balanceMode } });
  return row;
}

/** Deep check Nov 30 11:58 B42: sales tax booked on the order (net of refunds) above the order's tax as it is now. */
async function taxBookedAbove(orderId: number): Promise<number> {
  const [o] = await db.select({ tax: schema.orders.taxCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return 0;
  const r = (await db.execute(sql`SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -tax_cents ELSE tax_cents END), 0)::int AS t FROM book_entries WHERE order_id = ${orderId} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund')`)).rows[0] as { t: number };
  return Math.max(0, Number(r?.t ?? 0) - (o.tax ?? 0));
}

/** Money received on the order above its total and not yet given back (from Bookkeeping). */
async function overpaidNow(orderId: number): Promise<number> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return 0;
  const total = o.totalCents ?? o.subtotalCents;
  const r = (await db.execute(sql`SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_cents ELSE amount_cents END), 0)::int AS net FROM book_entries WHERE order_id = ${orderId} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund')`)).rows[0] as { net: number };
  return Math.max(0, Number(r?.net ?? 0) - total);
}

/**
 * The sales tax inside a refund (deep check A4): the order's tax (rentals and services) in the same share as the
 * refund is of the order total, never more than the tax not yet given back on earlier refunds of this order.
 */
export async function refundTaxShare(orderId: number, amountCents: number): Promise<number> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return 0;
  // Deep check 06:00 (Nov 27): taxCents already includes the services' tax (servicesTaxCents is the part of it the
  // services added), so adding it again gave back too much tax on orders with services
  const tax = o.taxCents ?? 0;
  const total = o.totalCents ?? o.subtotalCents;
  // Deep check Nov 30 11:58 B42: tax booked above the order's tax as it is now goes back first, in full
  const above = await taxBookedAbove(orderId);
  if (above > 0) return Math.min(amountCents, above + (tax > 0 && total > 0 ? Math.round((Math.max(0, amountCents - above) * tax) / total) : 0));
  if (tax <= 0 || total <= 0) return 0;
  const r = (await db.execute(sql`SELECT COALESCE(SUM(tax_cents) FILTER (WHERE kind = 'refund'), 0)::int AS t, COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_cents ELSE amount_cents END), 0)::int AS net FROM book_entries WHERE order_id = ${orderId} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund')`)).rows[0] as { t: number; net: number };
  // Money paid above the total (an overpayment) is given back first, with no tax in it
  const excess = Math.max(0, Number(r?.net ?? 0) - total);
  const portion = Math.max(0, amountCents - excess);
  return Math.max(0, Math.min(Math.round((portion * tax) / total), tax - Number(r?.t ?? 0)));
}

/** Plain words for the reasons cards companies give. */
export function plainReason(raw: string): string {
  const r = raw.toLowerCase();
  if (/already.*refund|charge_already_refunded/.test(r)) return "This payment was already refunded.";
  if (/greater than|exceeds|amount/.test(r) && /refund/.test(r)) return "The refund is more than what's left on this payment.";
  if (/insufficient|balance/.test(r)) return "There isn't enough in the payment account to cover this refund right now.";
  if (/not active yet/.test(r)) return raw;
  if (/invalid.*key|api key|unauthor|permission/.test(r)) return "The refund key isn't set up correctly. Nothing was refunded.";
  if (/not found|no such|invalid.*ref/.test(r)) return "The payment couldn't be found at the card company.";
  return `The card company didn't accept the refund (${raw}).`;
}

async function stripeRefund(ref: string, amount: number, o: Ord, fetcher?: typeof fetch, attemptId?: number) {
  // Extra check (09:00 P9): never wait forever, and no answer (or a Stripe server error) means the outcome is unknown,
  // never "nothing refunded": the refund stays counted until someone checks Stripe, so it is never refunded twice
  const timed: typeof fetch = (url, init) => (fetcher ?? fetch)(url, { ...init, signal: AbortSignal.timeout(25_000) });
  let re: { id: string; status: string; failure_reason?: string };
  try {
    re = await stripeApi<{ id: string; status: string; failure_reason?: string }>(
    "refunds",
    "POST",
    "/v1/refunds",
    // Bug 2 (Dec 1, 2026): the try's own row id is on the refund, so a try that got no answer is found at Stripe later
    { ...(ref.startsWith("pi_") ? { payment_intent: ref } : { charge: ref }), amount, reason: "requested_by_customer", metadata: { order_number: orderNumber(o.id), ...(attemptId ? { refund_try: String(attemptId) } : {}) } },
    // Deep check 0600 M32: one key per refund try (its reserved row), so a retry after a failed try is a new request
    // (the key used to repeat when nothing had been refunded yet, and Stripe answered with the old failure)
    { idempotencyKey: attemptId ? `refund-${o.id}-try-${attemptId}` : `refund-${o.id}-${o.refundedCents}-${amount}`, fetcher: timed },
    );
  } catch (e) {
    // Re-check Nov 28 (Admin session): 429 (too many requests) is also no clear answer; "Not active yet" sent nothing
    const status = e instanceof StripeError ? e.status : 0;
    const notSetUp = e instanceof Error && /^Not active yet/.test(e.message);
    if (notSetUp || (e instanceof StripeError && status > 0 && status < 500 && status !== 429)) throw e;
    throw new RefundUnknown(`No answer from Stripe (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (re.status === "failed" || re.status === "canceled") throw new RefundError(plainReason(re.failure_reason ?? re.status));
  return { id: re.id, status: re.status };
}

type StripeRefundRow = { id: string; amount: number; status: string; created: number; metadata?: Record<string, string> | null };

/**
 * Bug 2 (Dec 1, 2026, Hark for Abraham): an earlier Stripe refund on this order that got no answer ("unknown": a network
 * error or a timeout, so it may have gone through) is settled from Stripe's own list of refunds on the payment before
 * any new Stripe refund is sent. Before, the unknown row only lowered "at most", so a part refund could be sent again
 * and the customer refunded twice. Found at Stripe: recorded on the order (that row, never a second one); Stripe shows
 * it failed, or none at all after 2 minutes: the row is marked failed (nothing was refunded); Stripe cannot be checked,
 * or the try is younger than 2 minutes: no new refund is sent (the reason comes back). Null when a new refund may go.
 */
export async function settleUnknownStripeRefunds(o: Ord, payRef: string, fetcher?: typeof fetch, now = new Date()): Promise<string | null> {
  const open = await db
    .select()
    .from(schema.orderRefunds)
    .where(and(eq(schema.orderRefunds.orderId, o.id), eq(schema.orderRefunds.provider, "stripe"), eq(schema.orderRefunds.status, "unknown"), isNull(schema.orderRefunds.stripeRefundId)))
    .orderBy(asc(schema.orderRefunds.id));
  if (!open.length) return null;
  let list: StripeRefundRow[];
  try {
    const timed: typeof fetch = (url, init) => (fetcher ?? fetch)(url, { ...init, signal: AbortSignal.timeout(15_000) });
    list = (await stripeApi<{ data?: StripeRefundRow[] }>("refunds", "GET", "/v1/refunds", { ...(payRef.startsWith("pi_") ? { payment_intent: payRef } : { charge: payRef }), limit: 100 }, { fetcher: timed })).data ?? [];
  } catch (e) {
    return `An earlier refund on this order got no answer from Stripe, and Stripe could not be checked now (${e instanceof Error ? e.message : String(e)}). Nothing was sent. Check Stripe, then try again.`;
  }
  const known = new Set((await db.select({ id: schema.orderRefunds.stripeRefundId }).from(schema.orderRefunds).where(eq(schema.orderRefunds.provider, "stripe"))).map((r) => r.id).filter(Boolean) as string[]);
  const used = new Set<string>();
  for (const row of open) {
    const tagged = list.find((r) => r.metadata?.refund_try === String(row.id));
    // a try from before the tag: the same amount, this order, made from the try's time on, not recorded anywhere yet
    const guess = tagged
      ? null
      : list.find((r) => !r.metadata?.refund_try && !known.has(r.id) && !used.has(r.id) && r.amount === row.amountCents && r.metadata?.order_number === orderNumber(o.id) && r.created * 1000 >= row.createdAt.getTime() - 120_000);
    const match = tagged ?? guess ?? null;
    if (match) used.add(match.id);
    if (match && known.has(match.id)) {
      // Stripe's own notice already recorded this refund on its own row: this row is the same money, not counted again
      await db.update(schema.orderRefunds).set({ status: "failed", error: `The same refund is already recorded (${match.id}); this try is not counted again.` }).where(eq(schema.orderRefunds.id, row.id));
      continue;
    }
    if (match && match.status !== "failed" && match.status !== "canceled") {
      await applyRefund(o, { amountCents: row.amountCents, refundId: match.id, provider: "stripe", source: "admin", userId: row.userId ?? null, status: match.status, reservedId: row.id });
      await db.insert(schema.auditLog).values({ action: "payment.refund_unknown_settled", entityType: "order", entityId: String(o.id), after: { refundRow: row.id, refundId: match.id, amountCents: row.amountCents, found: true } });
      continue;
    }
    if (!match && now.getTime() - row.createdAt.getTime() < 120_000) return "An earlier refund on this order is still waiting for Stripe's answer. Nothing was sent. Try again in two minutes.";
    await db.update(schema.orderRefunds).set({ status: "failed", error: match ? `Stripe says this refund ${match.status} (${match.id}). Nothing was refunded.` : "Stripe shows no refund for this try. Nothing was refunded." }).where(eq(schema.orderRefunds.id, row.id));
    await db.insert(schema.auditLog).values({ action: "payment.refund_unknown_settled", entityType: "order", entityId: String(o.id), after: { refundRow: row.id, amountCents: row.amountCents, found: false, stripeStatus: match?.status ?? null } });
  }
  return null;
}

/** Sola (Cardknox) gateway: cc:refund by the saved transaction ref. */
/** No answer from the card company (timeout or network): the refund may or may not have gone through. */
export class RefundUnknown extends Error {}

/**
 * Refund anytime (Hark for Abraham, Nov 30, 2026, 10:50 PM): when Sola refuses a refund because the sale's batch is not
 * settled yet, the whole sale is voided instead (a void is how Sola gives back an unsettled sale); for part of it, Sola's
 * own message is shown as it is (a part refund can be done once the batch settles).
 */
const notSettled = (msg: string) => /settl|batch|not\s+closed|open\s+batch/i.test(msg);

async function solaRefund(ref: string, amount: number, fetcher: typeof fetch = fetch, wholeSale = false) {
  const pm = await import("@/lib/preview-money");
  if (await pm.previewBlocksMoney()) throw new RefundError(pm.PREVIEW_MONEY_MESSAGE);
  try {
    return await solaRefundOnly(ref, amount, fetcher);
  } catch (e) {
    if (!(e instanceof SolaRefused) || !notSettled(e.raw)) throw e instanceof SolaRefused ? new RefundError(plainReason(e.raw)) : e;
    if (!wholeSale) throw new RefundError(`Sola says: ${e.raw}. The batch is not settled yet, so only the whole sale can be given back now (void); a part refund works once Sola settles the batch.`);
    const key = process.env.SOLA_API_KEY;
    let res: Response;
    try {
      res = await fetcher("https://x1.cardknox.com/gatewayjson", {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: "cc:void", xRefNum: ref }),
      });
    } catch (err) {
      throw new RefundUnknown(`No answer from Sola (${err instanceof Error ? err.message : String(err)}).`);
    }
    const j = (await res.json().catch(() => ({}))) as { xResult?: string; xStatus?: string; xError?: string; xRefNum?: string };
    if (j.xResult !== "A") throw new RefundError(`Sola says: ${j.xError || j.xStatus || `answered ${res.status}`}`);
    return { id: `sola:${j.xRefNum || `void-${ref}`}`, status: "succeeded" };
  }
}

class SolaRefused extends Error {
  constructor(public raw: string) {
    super(raw);
  }
}

async function solaRefundOnly(ref: string, amount: number, fetcher: typeof fetch = fetch) {
  const key = process.env.SOLA_API_KEY;
  if (!key) throw new RefundError("Not active yet: SOLA_API_KEY isn't in Vercel.");
  // Deep check 0600 M33: never wait forever; no answer means the outcome is unknown (never "nothing refunded")
  let res: Response;
  try {
    res = await fetcher("https://x1.cardknox.com/gatewayjson", {
      method: "POST",
      signal: AbortSignal.timeout(25_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: "cc:refund", xRefNum: ref, xAmount: (amount / 100).toFixed(2) }),
    });
  } catch (e) {
    throw new RefundUnknown(`No answer from Sola (${e instanceof Error ? e.message : String(e)}).`);
  }
  const j = (await res.json().catch(() => ({}))) as { xResult?: string; xStatus?: string; xError?: string; xRefNum?: string };
  if (j.xResult !== "A" || !j.xRefNum) throw new SolaRefused(j.xError || j.xStatus || `Sola answered ${res.status}`);
  return { id: `sola:${j.xRefNum}`, status: "succeeded" };
}

async function alertOwner(o: Ord, amount: number, reason: string) {
  const owner = process.env.ADMIN_EMAIL;
  if (!owner) return;
  await sendEmail(owner, `Refund failed on order #${orderNumber(o.id)}`, `A refund of ${money(amount)} on order #${orderNumber(o.id)} didn't go through.\n\nReason: ${reason}\n\nNothing was refunded. Open the order: ${config.baseUrl()}${orderPath(o.id)}`, [], { hold: "ownerMoney" }).catch(() => null);
}

/**
 * Refund full or part of a paid order. Throws RefundError with the reason in plain words (and emails Abraham) when it
 * fails; a failed refund is still kept on the order.
 */
export async function refundOrder(orderId: number, amountCents: number | "full", userId: number | null, fetcher?: typeof fetch, opts: { ref?: string; mode?: RefundBalanceMode; approvalId?: number | null } | RefundBalanceMode = {}) {
  // the 5th argument: decision 88 / D17's balance mode (Admin's Refund panel), or { ref, mode } (the cancel question and
  // refund anytime name the card payment)
  const o5 = typeof opts === "string" ? { mode: opts } : opts;
  const mode: RefundBalanceMode = o5.mode ?? "final";
  const o = await orderById(orderId);
  if (!o) throw new RefundError("Order not found.");
  // Decision 88 / D17: the choice is only for a booking that stays booked; a cancelled booking's refund is always final
  const balanceMode: RefundBalanceMode = mode === "balance" && o.status !== "CANCELLED" ? "balance" : "final";
  // T10: the card payment itself, not the order's last way of paying. The cancel question (Nov 30, 2026) names the charge.
  const pick = async (x: Ord, exec: Pick<typeof db, "execute"> = db) => (o5.ref ? ((await cardChargesLeft(x, exec)) ?? []).find((c) => c.ref === o5.ref) ?? null : cardRefundTarget(x, exec));
  const pay = await pick(o);
  if (o5.ref && !pay) throw new RefundError("This card payment was not found on the order.");
  if (!pay) throw new RefundError("This order has no card payment to refund (only Stripe phone payments and Sola website payments can be refunded here).");
  // Q22: a Stripe backup payment with only the Admin-saved key: a test key counts as the sandbox
  const backupTest = pay.provider === "stripe" && !stripeKey("refunds") && (await (await import("@/lib/stripe-backup")).backupMode().catch(() => null)) === "test";
  const live = !refundsSandbox(pay.provider) && !backupTest;
  // Payments open question PA-15 (Dec 2, 2026): liveRefundsWho "permitted" (the default, today: the Owner and staff the
  // Owner allowed to refund) or "owner" (live refunds by the Owner only; test refunds as before)
  if (live && (await liveRefundsOn()) && !(await liveRefundAllowed(userId))) throw new RefundError("Live refunds are for the Owner only (Admin setting).");
  if (!(await liveRefundsOn()) && live)
    throw new RefundError(pay.provider === "stripe" && !stripeKey("refunds") && !(await (await import("@/lib/stripe-backup")).backupSecret("secret").catch(() => null)) ? "Not active yet: STRIPE_REFUNDS_KEY isn't in Vercel." : "Live refunds are off until Abraham approves them. Use the sandbox (test) keys for now.");
  // Bug 2 (Dec 1, 2026): an earlier Stripe refund with no answer is settled from Stripe first (never refunded twice)
  if (pay.provider === "stripe") {
    const blocked = await settleUnknownStripeRefunds(o, pay.ref, fetcher);
    if (blocked) throw new RefundError(blocked);
  }
  // Deep check A7 (Nov 27, 2026): two Refund clicks at once could both pass the "at most" check and refund twice. The
  // order is locked, refunds still being sent (the last 10 minutes) count as taken, and this refund's row is saved as
  // "sending" before the card company is asked; the row then gets the result.
  const reserved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${o.id} FOR UPDATE`);
    const [cur] = await tx.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    // also refunds that went through at the card company but could not be fully saved here (deep check 15a)
    // Re-check Nov 28 (M33): a refund still marked "sending" (the run stopped before the card company answered) keeps
    // counting with no time limit, like "unknown": it may have gone through, so it is never refunded again by mistake
    const sending = (await tx.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM order_refunds WHERE order_id = ${o.id} AND (status = 'sending' OR status = 'unknown' OR (status <> 'failed' AND error LIKE 'Refunded at the card company, but not fully saved%'))`)).rows[0] as { c: number };
    // T10: never more than the card payment itself (re-read inside the lock, as the amounts may have changed)
    const target = cur.paymentGroupId ? pay : ((await pick(cur, tx)) ?? pay);
    const left = Math.max(0, Math.min(refundable(cur), target.leftCents) - Number(sending?.c ?? 0));
    const amount = amountCents === "full" ? left : amountCents;
    if (!Number.isInteger(amount) || amount <= 0) return { error: left <= 0 && amountCents === "full" ? `At most ${money(0)} can be refunded on this order.` : "Enter an amount to refund." };
    if (amount > left) return { error: `At most ${money(left)} can be refunded on this order.` };
    const [row] = await tx.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: amount, status: "sending", provider: pay.provider, balanceMode, userId }).returning();
    return { id: row.id, amount };
  });
  if ("error" in reserved) throw new RefundError(reserved.error!);
  const amount = reserved.amount;
  // Phase plan item 4: above the Owner's amount, only the Owner refunds (empty = no limit, today)
  const overLimit = await refundAboveLimitRefusal(amount, userId, o.id, reserved.id);
  if (overLimit) {
    await db.update(schema.orderRefunds).set({ status: "failed", error: overLimit.slice(0, 500) }).where(eq(schema.orderRefunds.id, reserved.id));
    throw new RefundError(overLimit);
  }
  // Books Spec P0-1 (Dec 3, 2026): Books' Money Guard, right before the card company is asked (Off = today: does nothing).
  // When it stops the refund, this refund's reserved row is marked failed, so it never counts as money taken.
  try {
    const { requireMoneyApproval } = await import("@/lib/money-approval");
    await requireMoneyApproval("refund", { orderId: o.id, amountCents: amount, userId, approvalId: o5.approvalId ?? null });
  } catch (e) {
    await db.update(schema.orderRefunds).set({ status: "failed", error: e instanceof Error ? e.message.slice(0, 500) : "Stopped by the Money Guard." }).where(eq(schema.orderRefunds.id, reserved.id));
    throw new RefundError(e instanceof Error ? e.message : "Stopped by the Money Guard. Nothing was refunded.");
  }
  let r: { id: string; status: string };
  try {
    // the whole sale (nothing refunded on it yet, all of it now): may be voided when its batch is not settled
    const sale = pay.provider === "sola" ? (((await db.execute(sql`SELECT amount_cents FROM book_entries WHERE order_id = ${o.id} AND kind = 'income' AND ref = ${pay.ref} LIMIT 1`)).rows[0] as { amount_cents?: number } | undefined)?.amount_cents ?? null) : null;
    r = pay.provider === "stripe" ? await stripeRefund(pay.ref, amount, o, fetcher, reserved.id) : await solaRefund(pay.ref, amount, fetcher, sale !== null && Number(sale) === amount && pay.leftCents === amount);
  } catch (e) {
    if (e instanceof RefundUnknown) {
      // It may have gone through: the row stays counted ("unknown"), so it is never refunded again by mistake
      const company = pay.provider === "stripe" ? "Stripe" : "Sola";
      await db.update(schema.orderRefunds).set({ status: "unknown", error: `${e.message} Check ${company} before refunding again.`.slice(0, 300) }).where(eq(schema.orderRefunds.id, reserved.id));
      await db.insert(schema.auditLog).values({ userId, action: "payment.refund_unknown", entityType: "order", entityId: String(o.id), after: { amountCents: amount, provider: pay.provider, reason: e.message } });
      const owner = process.env.ADMIN_EMAIL;
      if (owner) await sendEmail(owner, `Refund on order #${orderNumber(o.id)}: no answer from ${company}`, `A refund of ${money(amount)} on order #${orderNumber(o.id)} got no answer from ${company} (${e.message}). It may or may not have gone through.\n\nCheck the transaction in ${company} before refunding again.\n\n${config.baseUrl()}${orderPath(o.id)}`, [], { hold: "ownerMoney" }).catch(() => null);
      throw new RefundError(`No answer from ${company}. The refund may have gone through: check ${company} before trying again. The Owner was emailed.`);
    }
    const reason = e instanceof RefundError ? e.message : plainReason(e instanceof StripeError || e instanceof Error ? e.message : String(e));
    await db.update(schema.orderRefunds).set({ status: "failed", error: reason.slice(0, 300) }).where(eq(schema.orderRefunds.id, reserved.id));
    await db.insert(schema.auditLog).values({ userId, action: "payment.refund_failed", entityType: "order", entityId: String(o.id), after: { amountCents: amount, provider: pay.provider, reason } });
    await alertOwner(o, amount, reason);
    throw new RefundError(reason);
  }
  // Deep check 15a (Nov 27, 2026): the card company refunded it. If saving it here fails, it is never shown as
  // "nothing was refunded": the row keeps the refund (with its id) and the Owner is emailed to check the books.
  try {
    return await applyRefund(o, { amountCents: amount, refundId: r.id, provider: pay.provider, source: "admin", userId, status: r.status, reservedId: reserved.id });
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await db.update(schema.orderRefunds).set({ status: r.status === "pending" ? "pending" : "succeeded", stripeRefundId: r.id, error: `Refunded at the card company, but not fully saved here: ${err}`.slice(0, 300) }).where(eq(schema.orderRefunds.id, reserved.id)).catch(() => undefined);
    await db.insert(schema.auditLog).values({ userId, action: "payment.refund_save_failed", entityType: "order", entityId: String(o.id), after: { amountCents: amount, provider: pay.provider, refundId: r.id, error: err } }).catch(() => undefined);
    const owner = process.env.ADMIN_EMAIL;
    if (owner) await sendEmail(owner, `Refund on order #${orderNumber(o.id)} went through but was not fully saved`, `A refund of ${money(amount)} on order #${orderNumber(o.id)} went through at ${pay.provider === "stripe" ? "Stripe" : "Sola"} (${r.id}), but saving it in Admin failed (${err}).\n\nDo not refund it again. Check the order's refunded amount and Bookkeeping.\n\n${config.baseUrl()}${orderPath(o.id)}`, [], { hold: "ownerMoney" }).catch(() => null);
    throw new RefundError(`The refund went through (${r.id}), but it could not be fully saved here. Do not refund again; the Owner was emailed to check the books.`);
  }
}

/**
 * Deep check 0600 M12 (second half, Nov 27, 2026): Stripe says a refund failed or was canceled after it was recorded
 * (pending or succeeded). The money never went back, so: the refund row is marked failed (kept, with the reason), the
 * order's refunded amount goes down again, each Bookkeeping refund entry of it gets a correction (the originals stay),
 * and the Owner is emailed. Runs once per refund (a row already failed is left alone). A refund recorded only by the
 * charge total (no refund id) can't be matched, so the Owner is emailed to check it.
 */
export async function reverseFailedRefund(refundId: string, reason: string, chargeOrIntent: string | null) {
  const owner = process.env.ADMIN_EMAIL;
  // Deep check Nov 30 11:58 B6: a dashboard refund split over the days of a booking is saved as `re_X` on the first day
  // with room and `re_X:day<id>` on the others (stripe-ops refundAcrossDays); every part is undone, not the first only
  const rows = await db
    .select()
    .from(schema.orderRefunds)
    .where(or(eq(schema.orderRefunds.stripeRefundId, refundId), like(schema.orderRefunds.stripeRefundId, `${refundId}:day%`)))
    .orderBy(asc(schema.orderRefunds.id));
  if (!rows.length) {
    const fallback = chargeOrIntent ? (await db.execute(sql`SELECT order_id FROM order_refunds WHERE stripe_refund_id LIKE ${`stripe-charge:${chargeOrIntent}:%`} LIMIT 1`)).rows[0] as { order_id: number } | undefined : undefined;
    if (fallback && owner) await sendEmail(owner, `A Stripe refund failed on order #${orderNumber(Number(fallback.order_id))}: check it`, `Stripe says refund ${refundId} failed (${reason}). It was recorded from the charge total, so it could not be matched to one refund automatically.\n\nCheck the order's refunded amount and Bookkeeping.\n\n${config.baseUrl()}${orderPath(Number(fallback.order_id))}`, [], { hold: "ownerMoney" }).catch(() => null);
    return null;
  }
  let first: typeof schema.orderRefunds.$inferSelect | null = null;
  for (const row of rows) {
    // once per part: a part already failed (or failed by a notice at the same moment) is left alone
    const [updated] = await db
      .update(schema.orderRefunds)
      .set({ status: "failed", error: `Failed at Stripe after it was recorded: ${reason}`.slice(0, 300) })
      .where(and(eq(schema.orderRefunds.id, row.id), ne(schema.orderRefunds.status, "failed")))
      .returning();
    if (!updated) {
      first ??= row;
      continue;
    }
    first ??= updated;
    const partId = row.stripeRefundId ?? refundId;
    const counted = row.status === "succeeded" || row.status === "pending" || row.status === "unknown";
    if (counted) {
      // Decision 88 / D17: a refund that had been added back to the balance due is no longer owed again
      const dueAgain = row.balanceMode === "balance" && (row.status === "succeeded" || row.status === "pending") ? row.amountCents : 0;
      await db.update(schema.orders).set({ refundedCents: sql`GREATEST(0, ${schema.orders.refundedCents} - ${row.amountCents})`, refundDueAgainCents: sql`GREATEST(0, ${schema.orders.refundDueAgainCents} - ${dueAgain})`, updatedAt: new Date() }).where(eq(schema.orders.id, row.orderId));
      const { reverseEntry } = await import("@/lib/books");
      const entries = (await db.execute(sql`SELECT e.id FROM book_entries e WHERE e.kind = 'refund' AND e.ref IN (${partId}, ${`${partId}:overpayment`}) AND e.corrects_id IS NULL AND NOT EXISTS (SELECT 1 FROM book_entries c WHERE c.corrects_id = e.id)`)).rows as { id: number }[];
      for (const e of entries) await reverseEntry(Number(e.id), `Stripe refund ${refundId} failed (${reason})`, null).catch((err) => console.error("[refund reverse]", err));
    }
    await db.insert(schema.auditLog).values({ action: "payment.refund_failed_later", entityType: "order", entityId: String(row.orderId), before: { status: row.status }, after: { refundId: partId, reason, amountCents: row.amountCents } });
    if (owner) await sendEmail(owner, `Refund failed on order #${orderNumber(row.orderId)}`, `Stripe says the refund of ${money(row.amountCents)} on order #${orderNumber(row.orderId)} (${refundId}) failed after it was recorded (${reason}). The money did not go back to the customer.\n\nThe order and Bookkeeping were corrected. Decide whether to refund again.\n\n${config.baseUrl()}${orderPath(row.orderId)}`, [], { hold: "ownerMoney" }).catch(() => null);
  }
  return first;
}

export async function refundsFor(orderId: number) {
  return db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, orderId)).orderBy(desc(schema.orderRefunds.createdAt));
}
