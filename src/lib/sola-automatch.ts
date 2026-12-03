import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { easternToDate, type SolaTxn } from "@/lib/sola-phonepay";

/**
 * Sola auto-match right away (Abraham, Thu Dec 3, 2026, 10:45 and 10:46 AM ET, decided: "Every time I order. On admin
 * page is booked, and paid. Match it right away. With the solas reference number. And Mark confirmed and paid.").
 *
 * Orders 11004 (Ref 11233348838) and 11001 (Ref 11232973936) were approved in Sola but not matched: the order checks
 * read Sola's list of approved sales for a time window, and a sale that was not in that list yet (or not in the window)
 * was missed until the hold ended. Now, as soon as Sola returns approved on an order (the order is "Card Approved"):
 *  - the sale is looked up in Sola by its own reference (Report:Transaction, no time window), and Sola's approved sales
 *    for the booking's invoice (HU-<order number>) are read too;
 *  - exactly one approved sale for this booking's invoice, for the amount charged, not recorded anywhere yet: recorded
 *    as Card (Sola) with Sola's reference, amount, card type and last 4, exactly as Sola's own notice would be
 *    (Paid in full and Confirmed when it covers the balance; a smaller amount is recorded and the balance stays due);
 *  - two or more such sales: Needs staff attention with a note listing them; nothing is recorded (never a guess);
 *  - none yet: tried again (every 30 seconds for 10 minutes while the order page or the card return page is open, then
 *    every 5 minutes by the scheduler until the hold ends, and once more at the end, see holdUnverifiedApprovals).
 * Declined and Error tries are never sales. A Sola reference is never recorded twice. Nothing is charged, voided or
 * refunded here, and the matching sends no message of its own (a payment recorded follows today's rules).
 * Switch: solaAutoMatchOn (Payments, default On: Abraham's decision).
 */
export const FAST_EVERY_MS = 30_000;
export const FAST_FOR_MS = 10 * 60_000;
export const SLOW_EVERY_MS = 5 * 60_000;

export type AutoMatch = { result: "recorded" | "waiting" | "ambiguous" | "not_waiting" | "off" | "unavailable"; refs?: string[]; error?: string };

export const autoMatchOn = (s: Record<string, unknown>) => s.solaAutoMatchOn !== false && s.solaAutoMatchOn !== "false";

/** One row of Sola's report as a sale (the same fields the approved-sales list reads). */
export function txnFromRow(r: Record<string, unknown>): SolaTxn {
  const status = String(r.xResponseResult ?? r.xStatus ?? r.xResult ?? "");
  return {
    refNum: String(r.xRefNum ?? ""),
    amountCents: Math.round(Number(r.xAmount ?? r.xAuthAmount ?? 0) * 100),
    at: whenOf(String(r.xEnteredDate ?? "")),
    invoice: r.xInvoice ? String(r.xInvoice) : null,
    last4: (String(r.xMaskedCardNumber ?? "").match(/(\d{4})\s*$/) ?? [])[1] ?? null,
    cardType: r.xCardType ? String(r.xCardType) : null,
    approved: /^(approv|a$)/i.test(status.trim()),
    command: r.xCommand ? String(r.xCommand) : null,
    voided: /^(1|true|yes)$/i.test(String(r.xVoid ?? "")) || /void/i.test(String(r.xStatus ?? "")),
  };
}

function whenOf(s: string): Date {
  // the sale's own time when Sola gives it (Eastern); otherwise now (only used for the day it is booked on)
  const d = easternToDate(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** One Sola sale by its reference (read-only), or null when Sola does not know it. Throws when Sola cannot be read. */
export async function solaSaleByRef(ref: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<SolaTxn | null> {
  const key = env.SOLA_API_KEY;
  if (!key) throw new Error("SOLA_API_KEY is not set");
  const res = await fetcher("https://x1.cardknox.com/reportjson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: "Hup Up Attractions", xSoftwareVersion: "1.0", xCommand: "Report:Transaction", xRefNum: ref }),
    signal: AbortSignal.timeout(5_000),
  });
  const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xReportData?: Record<string, unknown>[] };
  if (j.xResult && j.xResult !== "S") {
    if (/not found|no record/i.test(j.xError ?? "")) return null;
    throw new Error(j.xError || j.xResult);
  }
  const row = (j.xReportData ?? []).find((x) => String(x.xRefNum ?? "") === ref);
  return row ? txnFromRow(row) : null;
}

/** The references and amounts Sola returned approved on this booking (Card Approved), newest first. */
async function approvedReturns(ids: number[]): Promise<{ ref: string; cents: number | null }[]> {
  if (!ids.length) return [];
  const rows = (
    await db.execute(sql`SELECT after FROM audit_log WHERE action = 'payment.card_approved' AND entity_type = 'order' AND entity_id IN (${sql.join(ids.map((i) => sql`${String(i)}`), sql`, `)}) ORDER BY id DESC LIMIT 20`)
  ).rows as { after: unknown }[];
  const out = new Map<string, number | null>();
  for (const r of rows) {
    const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after) as { solaRef?: string; cents?: number | null } | null;
    if (a?.solaRef && !out.has(a.solaRef)) out.set(a.solaRef, typeof a.cents === "number" ? a.cents : null);
  }
  return [...out].map(([ref, cents]) => ({ ref, cents }));
}

/**
 * Match one booking now. Never throws (a Sola error is "unavailable", tried again later).
 * deps.byRef / deps.list stand in for Sola in tests.
 */
export async function autoMatchOrder(
  orderId: number,
  opts: { source: string; fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; settings?: Record<string, unknown>; byRef?: (ref: string) => Promise<SolaTxn | null>; list?: (since: Date) => Promise<SolaTxn[]> },
): Promise<AutoMatch> {
  try {
    const settings = opts.settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
    if (!autoMatchOn(settings)) return { result: "off" };
    const env = opts.env ?? process.env;
    const { solaCheckReady, solaSalesSince, refsSeen, confirmFromSola, givenBackInSola } = await import("@/lib/sola-confirm");
    if (!opts.byRef && !opts.list && !solaCheckReady(env)) return { result: "unavailable", error: "SOLA_API_KEY is not set" };
    const { getPaymentGroup } = await import("@/lib/orders");
    const group = await getPaymentGroup(orderId);
    if (!group || group.paid) return { result: "not_waiting" };
    const ids = group.orders.map((d) => d.order.id);
    if (group.orders.every((d) => d.order.status === "CANCELLED")) return { result: "not_waiting" };
    const now = opts.now ?? new Date();
    const { orderIdFromInvoice } = await import("@/lib/sola");
    const { isSaleTxn } = await import("@/lib/sola-phonepay");
    const returns = await approvedReturns(ids);
    // 1. by Sola's own reference (no time window)
    const byRef = opts.byRef ?? ((ref: string) => solaSaleByRef(ref, opts.fetcher, env));
    const found = new Map<string, SolaTxn>();
    for (const r of returns) {
      const t = await byRef(r.ref);
      if (t) found.set(t.refNum, t);
    }
    // 2. Sola's approved sales since the booking began (a wide window: a few hours either side)
    const since = new Date(Math.min(...group.orders.map((d) => d.order.createdAt.getTime()), now.getTime()) - 6 * 3600_000);
    const list = opts.list ?? ((s: Date) => solaSalesSince(s, { fetcher: opts.fetcher, env, now: new Date(now.getTime() + 24 * 3600_000) }));
    for (const t of await list(since).catch((e: Error) => {
      if (found.size) return [] as SolaTxn[]; // the reference lookup answered; the list is a second source only
      throw e;
    }))
      if (!found.has(t.refNum)) found.set(t.refNum, t);
    // approved sales of this booking's invoice, not given back, not recorded anywhere yet
    const mine = [...found.values()].filter((t) => ids.includes(orderIdFromInvoice(t.invoice) ?? -1));
    let sales = mine.filter((t) => t.approved && t.refNum && t.amountCents > 0 && isSaleTxn(t));
    const seen = await refsSeen(sales.map((t) => t.refNum));
    // Payments' review (Dec 3, 2026): the same checks as the sweep: a sale refunded or voided inside Sola is never recorded
    const back = await givenBackInSola(mine, `auto-match: ${opts.source}`);
    sales = sales.filter((t) => !seen.has(t.refNum) && !back.has(t.refNum));
    const undos = mine.filter((t) => !isSaleTxn(t));
    // the amount charged: what Sola returned on the card page (when it said)
    const amounts = new Set(returns.map((r) => r.cents).filter((c): c is number => c !== null));
    if (amounts.size) sales = sales.filter((t) => amounts.has(t.amountCents));
    if (!sales.length) return { result: "waiting" };
    if (sales.length > 1) {
      await needsAttention(ids, orderId, sales, opts.source);
      return { result: "ambiguous", refs: sales.map((t) => t.refNum) };
    }
    const r = await confirmFromSola(orderId, { source: `auto-match: ${opts.source}`, txns: [...sales, ...undos], env, now });
    if (r.result === "recorded") {
      await db.insert(schema.auditLog).values({ action: "payment.sola_auto_matched", entityType: "order", entityId: String(orderId), after: { solaRef: sales[0].refNum, cents: sales[0].amountCents, source: opts.source } });
      return { result: "recorded", refs: r.refs };
    }
    return r.result === "unavailable" ? { result: "unavailable", error: r.error } : { result: "waiting" };
  } catch (e) {
    const error = ((e as Error)?.message ?? String(e)).slice(0, 200);
    console.error(`[sola auto-match] order ${orderId} (${opts.source}):`, error);
    return { result: "unavailable", error };
  }
}

/** Two or more approved sales could be this payment: Needs staff attention with the list (once per set). */
async function needsAttention(ids: number[], orderId: number, sales: SolaTxn[], source: string) {
  const refs = sales.map((t) => t.refNum).sort();
  const key = refs.join(",");
  const done = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.sola_auto_match_ambiguous' AND entity_id = ${String(orderId)} AND after->>'refs' = ${key} LIMIT 1`);
  if (done.rows.length) return;
  const list = sales.map((t) => `Ref ${t.refNum} $${(t.amountCents / 100).toFixed(2)}${t.last4 ? ` card ending ${t.last4}` : ""}`).join("; ");
  const note = `Sola shows ${sales.length} approved sales that could be this payment (${list}). None was recorded: check them in Sola, then record the right one with its Ref #. `;
  const { CARD_WAITING } = await import("@/lib/card-status-of");
  const flagged = await db
    .update(schema.orders)
    .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${note}` })
    .where(and(inArray(schema.orders.id, ids), inArray(schema.orders.status, [...CARD_WAITING]), sql`${schema.orders.paidCents} <= 0`))
    .returning({ id: schema.orders.id });
  const { explainStatus } = await import("@/lib/status-history");
  for (const f of flagged) await explainStatus(f.id, "NEEDS_ATTENTION", note.trim()).catch(() => undefined);
  await db.insert(schema.auditLog).values({ action: "payment.sola_auto_match_ambiguous", entityType: "order", entityId: String(orderId), after: { refs: key, list, source, flagged: flagged.map((f) => f.id) } });
}

/** The orders still Card Approved (Sola said approved, nothing recorded), for the scheduler. */
export async function cardApprovedWaiting(): Promise<number[]> {
  const { CARD_APPROVED, CARD_WAITING } = await import("@/lib/card-status-of");
  const rows = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(eq(schema.orders.paymentResult, CARD_APPROVED), inArray(schema.orders.status, [...CARD_WAITING]), sql`${schema.orders.paidCents} <= 0`));
  return rows.map((r) => r.id);
}

/** The scheduler's run (every 5 minutes while an order is Card Approved): each waiting order is tried once. */
export async function autoMatchWaiting(source = "5-minute check"): Promise<{ tried: number; recorded: number[]; ambiguous: number[] }> {
  const ids = await cardApprovedWaiting();
  const recorded: number[] = [];
  const ambiguous: number[] = [];
  const done = new Set<number>();
  for (const id of ids) {
    if (done.has(id)) continue;
    const { getPaymentGroup } = await import("@/lib/orders");
    for (const d of (await getPaymentGroup(id))?.orders ?? []) done.add(d.order.id);
    const r = await autoMatchOrder(id, { source });
    if (r.result === "recorded") recorded.push(id);
    if (r.result === "ambiguous") ambiguous.push(id);
  }
  const left = (await cardApprovedWaiting()).length;
  const { armWake } = await import("@/lib/wake-flags");
  await armWake("card-approved", left ? new Date(Date.now() + SLOW_EVERY_MS) : null);
  return { tried: ids.length, recorded, ambiguous };
}

/**
 * Fix 2 (Abraham, Dec 3, 2026): an order paid in full keeps no "Card Approved, waiting for Sola's records" banner,
 * however it was paid (matched, recorded by hand with the Ref #, cash or other). Only the live banner changes: the
 * payment, amounts, status and history stay. Returns the orders cleared (logged once per run).
 */
export async function clearStaleCardBanners(): Promise<number[]> {
  const rows = await db
    .update(schema.orders)
    .set({ paymentResult: "approved" })
    .where(and(eq(schema.orders.paymentResult, "card_approved"), sql`${schema.orders.paidCents} > 0`, sql`${schema.orders.totalCents} IS NOT NULL`, sql`${schema.orders.paidCents} >= ${schema.orders.totalCents}`))
    .returning({ id: schema.orders.id });
  if (rows.length) await db.insert(schema.auditLog).values({ action: "payment.stale_card_banner_cleared", entityType: "order", entityId: String(rows[0].id), after: { orders: rows.map((r) => r.id), count: rows.length, note: "Paid in full: the Card Approved banner was cleared; payment, amounts and status unchanged" } });
  return rows.map((r) => r.id);
}

/** How many banners Fix 2 cleared so far (from the activity log). */
export async function staleBannersCleared(): Promise<number> {
  const r = await db.execute(sql`SELECT COALESCE(SUM((after->>'count')::int), 0)::int AS n FROM audit_log WHERE action = 'payment.stale_card_banner_cleared'`);
  return Number((r.rows[0] as { n?: number } | undefined)?.n ?? 0);
}

export type ApprovedNotPaid = { orderId: number; orderNumber: string; customer: string | null; status: string; paidCents: number; totalCents: number | null; refNum: string; cents: number; at: Date };

/**
 * Fix 3 (read-only): orders of the last `days` days not paid in full that have an approved Sola sale for their invoice
 * (HU-<order number>). Listed for Abraham; nothing is recorded from this list.
 */
export async function approvedSalesOnUnpaidOrders(days = 30, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; txns?: SolaTxn[] } = {}): Promise<ApprovedNotPaid[]> {
  const now = deps.now ?? new Date();
  const { solaSalesSince } = await import("@/lib/sola-confirm");
  const txns = deps.txns ?? (await solaSalesSince(new Date(now.getTime() - days * 86_400_000), { fetcher: deps.fetcher, env: deps.env, now: new Date(now.getTime() + 24 * 3600_000), timeoutMs: 20_000 }));
  const { orderIdFromInvoice } = await import("@/lib/sola");
  const { isSaleTxn } = await import("@/lib/sola-phonepay");
  const sales = txns.filter((t) => t.approved && t.refNum && t.amountCents > 0 && isSaleTxn(t) && orderIdFromInvoice(t.invoice));
  if (!sales.length) return [];
  const ids = [...new Set(sales.map((t) => orderIdFromInvoice(t.invoice)!))];
  const rows = await db
    .select({ id: schema.orders.id, status: schema.orders.status, paid: schema.orders.paidCents, total: schema.orders.totalCents, createdAt: schema.orders.createdAt, customer: schema.customers.name })
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(inArray(schema.orders.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const { orderNumber } = await import("@/lib/order-number");
  const since = now.getTime() - days * 86_400_000;
  return sales
    .map((t) => ({ t, o: byId.get(orderIdFromInvoice(t.invoice)!) }))
    .filter(({ o }) => o && o.createdAt.getTime() >= since && !(o.total !== null && o.paid >= o.total && o.paid > 0))
    .map(({ t, o }) => ({ orderId: o!.id, orderNumber: orderNumber(o!.id), customer: o!.customer, status: o!.status, paidCents: o!.paid, totalCents: o!.total, refNum: t.refNum, cents: t.amountCents, at: t.at }))
    .sort((a, b) => a.orderId - b.orderId);
}
