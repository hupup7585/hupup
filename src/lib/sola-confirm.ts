import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderIdFromInvoice } from "@/lib/sola";
import { isSaleTxn, type SolaTxn } from "@/lib/sola-phonepay";

/**
 * Safety net for Sola card payments (order 1094, Nov 29, 2026, 2:19 PM: an approved card sale on Sola's secure card
 * page, invoice HU-1094, never reached the order; Admin kept it "Not paid" and its hold would have been released).
 *
 * The order is confirmed from Sola's own report (Report:Approved, read-only, SOLA_API_KEY), never from a URL or a
 * click: an approved sale whose invoice is this order (or a day booked with it) and whose Sola reference is not
 * recorded anywhere yet is handled exactly as Sola's notice would be (src/lib/sola-notice.ts): Card (Sola), Paid,
 * the paid text, the books. Used
 *  - before any hold is released (the clock's release, a staff hold's end): a sale found is recorded instead
 *  - when the customer comes back from the card page (/paid)
 *  - when staff open the order in Admin (a payment link or Charge card now waiting)
 * An order already paid in full (for example recorded by hand, as order 1094) is never charged again here: the sale
 * is noted in the activity log only.
 */
export type SolaCheck = { result: "recorded" | "none" | "already_paid" | "unavailable"; refs?: string[]; error?: string };

export const solaCheckReady = (env: Record<string, string | undefined> = process.env) => Boolean(env.SOLA_API_KEY);

/** How far back to look: the order's own start (a little before), at most 7 days. */
function startFor(created: Date[], now: Date) {
  const earliest = Math.min(...created.map((d) => d.getTime()), now.getTime());
  return new Date(Math.max(earliest - 10 * 60_000, now.getTime() - 7 * 86_400_000));
}

export async function solaSalesSince(since: Date, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; timeoutMs?: number } = {}): Promise<SolaTxn[]> {
  const { solaApprovedBetween } = await import("@/lib/sola-phonepay");
  // Sola auto-match (Dec 3, 2026, orders 11001 and 11004): the window's end is 6 hours past now, so a sale made minutes
  // ago is in it however Sola reads the times (Eastern, as sent, or UTC); a later end lists nothing extra
  return solaApprovedBetween(since, new Date((deps.now ?? new Date()).getTime() + 6 * 3600_000), deps.fetcher ?? fetch, deps.env ?? process.env, deps.timeoutMs ?? 5_000);
}

/** Every Sola reference already counted: on an order, in the books, in an approved notice, or a phone payment. */
export async function refsSeen(refs: string[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  const seen = new Set<string>();
  for (const r of await db.select({ ref: schema.orders.solaRefNum }).from(schema.orders).where(inArray(schema.orders.solaRefNum, refs))) if (r.ref) seen.add(r.ref);
  for (const r of await db.select({ ref: schema.bookEntries.ref }).from(schema.bookEntries).where(inArray(schema.bookEntries.ref, refs))) if (r.ref) seen.add(r.ref);
  for (const r of await db.select({ ref: schema.phonepayAttempts.solaRef }).from(schema.phonepayAttempts).where(inArray(schema.phonepayAttempts.solaRef, refs))) if (r.ref) seen.add(r.ref);
  for (const ref of refs) {
    const a = await db.execute(sql`SELECT 1 FROM audit_log WHERE action IN ('payment.approved', 'payment.sola_found_recorded_by_hand') AND after->>'solaRef' = ${ref} LIMIT 1`); // V39-3: a sale noted as recorded by hand
    if (a.rows.length) seen.add(ref);
  }
  return seen;
}

/** W20b: the Sola references of refunds sent from Admin (order_refunds "sola:<ref>"), so they never hold a sale back. */
export async function ourSolaRefunds(txns: SolaTxn[]): Promise<Set<string>> {
  const { isUndoTxn } = await import("@/lib/sola-phonepay");
  const refs = txns.filter((t) => isUndoTxn(t) && t.refNum).map((t) => `sola:${t.refNum}`);
  if (!refs.length) return new Set();
  const rows = await db.select({ id: schema.orderRefunds.stripeRefundId }).from(schema.orderRefunds).where(inArray(schema.orderRefunds.stripeRefundId, refs));
  return new Set(rows.map((r) => (r.id ?? "").replace(/^sola:/, "")).filter(Boolean));
}

/**
 * W20b: sales of these orders given back inside Sola (refunded or voided there): never recorded as paid, noted once in
 * the activity log so staff can see why.
 */
export async function givenBackInSola(txns: SolaTxn[], source: string): Promise<Set<string>> {
  const { givenBackRefs } = await import("@/lib/sola-phonepay");
  const back = givenBackRefs(txns, await ourSolaRefunds(txns));
  for (const t of txns.filter((x) => back.has(x.refNum) && orderIdFromInvoice(x.invoice))) {
    const noted = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.sola_found_given_back"), sql`${schema.auditLog.after}->>'solaRef' = ${t.refNum}`)).limit(1);
    if (!noted.length) await db.insert(schema.auditLog).values({ action: "payment.sola_found_given_back", entityType: "order", entityId: String(orderIdFromInvoice(t.invoice)), after: { solaRef: t.refNum, cents: t.amountCents, source, note: "Approved in Sola, then refunded or voided in Sola, so it was not recorded as paid" } });
  }
  return back;
}

/**
 * Look in Sola for an approved sale of this order that is not recorded yet, and record it. `txns` lets a sweep read
 * Sola's report once for many orders. Never throws: a Sola error is { result: "unavailable", error }.
 */
export async function confirmFromSola(orderId: number, opts: { source: string; txns?: SolaTxn[]; fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = { source: "check" }): Promise<SolaCheck> {
  const env = opts.env ?? process.env;
  if (!opts.txns && !solaCheckReady(env)) return { result: "unavailable", error: "SOLA_API_KEY is not set" };
  try {
    const { getPaymentGroup } = await import("@/lib/orders");
    const group = await getPaymentGroup(orderId);
    if (!group) return { result: "none" };
    const ids = new Set(group.orders.map((d) => d.order.id));
    const now = opts.now ?? new Date();
    const txns = opts.txns ?? (await solaSalesSince(startFor(group.orders.map((d) => d.order.createdAt), now), { fetcher: opts.fetcher, env, now }));
    const mine = txns
      .filter((t) => t.approved && isSaleTxn(t) && t.refNum && ids.has(orderIdFromInvoice(t.invoice) ?? -1)) // V39-2: sales only
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    if (!mine.length) return { result: "none" };
    const seen = await refsSeen(mine.map((t) => t.refNum));
    // W20b (Dec 1, 2026): a sale refunded or voided inside Sola's own site is not money received: never recorded
    const back = await givenBackInSola(txns.filter((t) => ids.has(orderIdFromInvoice(t.invoice) ?? -1)), opts.source);
    const fresh = mine.filter((t) => !seen.has(t.refNum) && !back.has(t.refNum));
    if (!fresh.length) return { result: "none" };
    const orderOf = (t: SolaTxn) => orderIdFromInvoice(t.invoice)!;
    if (group.paid) {
      // Already paid in full (recorded by hand before the sale was found): never counted twice; noted once
      for (const t of fresh) {
        // Deep check Nov 30 11:58 B29: the check and the note are one step per reference (the sweep and /paid at the same
        // moment both found "not noted" and the Owner got the refund email twice)
        const first = await db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`sola-found-paid:${t.refNum}`}))`);
          const noted = await tx.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "payment.sola_found_already_paid"), sql`${schema.auditLog.after}->>'solaRef' = ${t.refNum}`)).limit(1);
          if (noted.length) return false;
          await tx.insert(schema.auditLog).values({ action: "payment.sola_found_already_paid", entityType: "order", entityId: String(orderOf(t)), after: { solaRef: t.refNum, cents: t.amountCents, source: opts.source, note: "Approved in Sola; the order was already paid in full, so it was not counted again" } });
          return true;
        });
        if (!first) continue;
        // Deep check Nov 30 03:00 Z8: when the booking was paid through Sola (every paid day carries a Sola reference, so
        // this is not the order 1094 "recorded by hand" case), this sale is a second real charge: the Owner gets the same
        // "please refund" email as when Sola's own notice reports it (it was only in the activity log)
        // Payments audit Dec 2: a booking paid through the Stripe backup gets the same step as Sola's own notice (the late
        // Sola sale voided in Sola, Owner emailed); a booking paid by Stripe gets the "please refund" email too (only a
        // payment recorded by hand, order 1094, stays a note)
        const ids = group.orders.map((d) => d.order.id);
        const sb = await import("@/lib/stripe-backup");
        if ((await sb.paidByBackup(ids).catch(() => false)) && (await sb.lateSolaSaleAfterBackup(orderOf(t), t.refNum, t.amountCents, opts.fetcher).catch(() => false))) continue;
        const paidBySola = group.orders.filter((d) => d.order.paidCents > 0).every((d) => Boolean(d.order.solaRefNum || d.order.stripePaymentId));
        if (paidBySola) {
          const { overpaidAlert } = await import("@/lib/orders");
          await overpaidAlert(orderOf(t), t.amountCents, "sola", t.refNum).catch((e) => console.error("[sola check] overpaid alert", (e as Error).message));
        }
      }
      return { result: "already_paid", refs: fresh.map((t) => t.refNum) };
    }
    const { processSolaNotice } = await import("@/lib/sola-notice");
    const done: string[] = [];
    // Deep check Nov 29 14:58 V39-3: a card payment recorded by hand with no Sola reference (before U5, or as "other")
    // is the same money as a Sola sale of that amount: the sale is noted for the Owner, never counted a second time.
    // Each hand record answers for one sale only.
    const handRows = (
      await db.execute(sql`SELECT a.id, (a.after->>'cents')::int AS cents FROM audit_log a
        WHERE a.action = 'order.payment_recorded' AND a.entity_type = 'order' AND a.entity_id IN (${sql.join([...ids].map((i) => sql`${String(i)}`), sql`, `)})
          AND COALESCE(a.after->>'solaRef', '') = '' AND COALESCE(a.after->>'method', '') IN ('sola', 'card', 'other')
          AND NOT EXISTS (SELECT 1 FROM audit_log n WHERE n.action = 'payment.sola_found_recorded_by_hand' AND n.after->>'handRecord' = a.id::text)
        ORDER BY a.id`)
    ).rows as { id: number; cents: number }[];
    const toRecord: SolaTxn[] = [];
    for (const t of fresh) {
      const hand = handRows.find((r) => Number(r.cents) === t.amountCents);
      if (!hand) {
        toRecord.push(t);
        continue;
      }
      handRows.splice(handRows.indexOf(hand), 1);
      await db.insert(schema.auditLog).values({ action: "payment.sola_found_recorded_by_hand", entityType: "order", entityId: String(orderOf(t)), after: { solaRef: t.refNum, cents: t.amountCents, handRecord: String(hand.id), source: opts.source, note: "Approved in Sola; a payment of the same amount was recorded by hand with no Sola reference, so it was not counted again" } });
      const { alertOwner } = await import("@/lib/ops-alerts");
      const { orderNumber } = await import("@/lib/orders");
      await alertOwner(
        "a Sola payment may already be recorded by hand",
        `Sola shows an approved card payment of $${(t.amountCents / 100).toFixed(2)} (reference ${t.refNum}) for order #${orderNumber(orderOf(t))}. A payment of the same amount was recorded by hand on this booking with no Sola reference, so it was not counted again. Please check that they are the same payment.`,
        { type: "order", id: String(orderOf(t)) },
      ).catch(() => undefined);
    }
    for (const t of toRecord) {
      const fields: Record<string, string> = { xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: t.invoice ?? "", xAuthAmount: (t.amountCents / 100).toFixed(2), xRefNum: t.refNum };
      if (t.last4) fields.xMaskedCardNumber = `xxxxxxxxxxxx${t.last4}`;
      if (t.cardType) fields.xCardType = t.cardType; // Sola auto-match (Dec 3, 2026): the card type is kept with the payment
      if (t.at && !Number.isNaN(t.at.getTime())) fields.hupBookDate = t.at.toLocaleDateString("en-CA", { timeZone: "America/New_York" }); // deep check Nov 30 W: the day it was charged
      // Deep check Nov 30 (06:15 merge, decision 14): the sale's own time, Eastern, as Sola's report gives it, so "paid after the
      // Shabbes / Yom Tov cut-off" is decided by when the card was charged, never by when this check found the sale
      if (t.at && !Number.isNaN(t.at.getTime())) fields.xEnteredDate = t.at.toLocaleString("sv-SE", { timeZone: "America/New_York" });
      const was = await db.select({ status: schema.orders.status, paid: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, orderOf(t))).limit(1);
      const r = await processSolaNotice(fields);
      const text = await r.text();
      // Hark, Nov 30, 10:21 PM: each order this check records keeps its status before and after (Admin > System status)
      const now2 = await db.select({ status: schema.orders.status, paid: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, orderOf(t))).limit(1);
      await db.insert(schema.auditLog).values({ action: "payment.sola_report_recorded", entityType: "order", entityId: String(orderOf(t)), before: { status: was[0]?.status ?? null, paidCents: was[0]?.paid ?? null }, after: { solaRef: t.refNum, cents: t.amountCents, source: opts.source, result: text, status: now2[0]?.status ?? null, paidCents: now2[0]?.paid ?? null } });
      if (r.ok) done.push(t.refNum);
    }
    return done.length ? { result: "recorded", refs: done } : { result: "none" };
  } catch (e) {
    const error = ((e as Error)?.message ?? String(e)).slice(0, 200);
    console.error(`[sola confirm] order ${orderId} (${opts.source}):`, error);
    return { result: "unavailable", error };
  }
}

/** The same, never waiting longer than `ms` (a page that must still open when Sola is slow). */
export async function confirmFromSolaQuick(orderId: number, source: string, ms = 5000): Promise<SolaCheck> {
  if (!solaCheckReady()) return { result: "unavailable", error: "SOLA_API_KEY is not set" };
  return Promise.race([confirmFromSola(orderId, { source }), new Promise<SolaCheck>((res) => setTimeout(() => res({ result: "unavailable", error: "Sola did not answer in time" }), ms))]);
}

/**
 * Before holds are released: which of these orders did Sola already approve a sale for? Those are recorded (and so no
 * longer released); orders that could not be checked (Sola did not answer) are kept for the next run. Without
 * SOLA_API_KEY nothing can be checked, and the release goes on as before.
 */
/**
 * Deep check Nov 29 14:58 V13: while Sola's report cannot be read (a wrong key, an outage), a hold is kept at most this
 * long past its end, then released as before (a payment that still comes in is handled as a late payment); the Owner is
 * emailed once a day while it lasts. Before, every expired payment-link hold kept its items for good, with no alert.
 */
export const SOLA_UNREADABLE_KEEP_MS = 60 * 60_000;

export async function settleBeforeRelease(orderIds: number[], source: string, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = {}): Promise<{ release: number[]; recorded: number[]; kept: number[] }> {
  const r = await settleWithSola(orderIds, source, deps);
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): an order still "Card Approved" (Sola returned approved, the sale
  // not found in Sola's records) is never released: it is marked Needs staff attention and the Owner is emailed
  const held = await (await import("@/lib/card-status")).holdUnverifiedApprovals(r.release).catch(() => [] as number[]);
  return held.length ? { release: r.release.filter((id) => !held.includes(id)), recorded: r.recorded, kept: [...r.kept, ...held] } : r;
}

async function settleWithSola(orderIds: number[], source: string, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = {}): Promise<{ release: number[]; recorded: number[]; kept: number[] }> {
  const env = deps.env ?? process.env;
  if (!orderIds.length || !solaCheckReady(env)) return { release: orderIds, recorded: [], kept: [] };
  const now = deps.now ?? new Date();
  const rows = await db.select({ id: schema.orders.id, created: schema.orders.createdAt, ends: schema.orders.holdExpiresAt }).from(schema.orders).where(inArray(schema.orders.id, orderIds));
  const endsOf = new Map(rows.map((r) => [r.id, r.ends]));
  // V13: only a hold that ended less than an hour ago waits for Sola; an older one is released
  const unreadable = async (ids: number[], error: string) => {
    const keep = ids.filter((id) => {
      const e = endsOf.get(id);
      return e != null && now.getTime() - e.getTime() < SOLA_UNREADABLE_KEEP_MS;
    });
    const gone = ids.filter((id) => !keep.includes(id));
    console.error(`[sola confirm] ${source}: Sola's report could not be read; ${keep.length} hold(s) kept for the next run, ${gone.length} released after an hour:`, error);
    await alertSolaUnreadable(error, now).catch(() => undefined);
    return { keep, gone };
  };
  let txns: SolaTxn[];
  try {
    txns = await solaSalesSince(startFor(rows.map((r) => r.created), now), { ...deps, env, now });
  } catch (e) {
    const { keep, gone } = await unreadable(orderIds, (e as Error).message);
    return { release: gone, recorded: [], kept: keep };
  }
  const release: number[] = [];
  const recorded: number[] = [];
  const unavailable: number[] = [];
  let lastError = "";
  // Hotline deep check B item 9 (Dec 1, 2026): a phone card charge carries the caller's phone in Sola's Invoice field, not
  // the order number, so it is never found by the order-number checks below: the orders' phone card tries are looked at
  // first (an open try, and a try that could not be confirmed); a charge found pays the order instead of releasing it
  {
    const { checkOpenPhoneTries, recheckUnconfirmedPhoneTries } = await import("@/lib/sola-phonepay");
    await checkOpenPhoneTries({ orderIds, olderThanMin: 20 }, { fetcher: deps.fetcher, now: () => now }).catch(() => []); // a try still going on is left to its call
    await recheckUnconfirmedPhoneTries(orderIds, { fetcher: deps.fetcher }).catch(() => false);
  }
  for (const id of orderIds) {
    const [paidNow] = await db.select({ paid: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
    if ((paidNow?.paid ?? 0) > 0) {
      recorded.push(id);
      continue;
    }
    const r = await confirmFromSola(id, { source, txns, env, now });
    if (r.result === "recorded" || r.result === "already_paid") {
      // A sale found for ANOTHER day of the same booking (Charge card now on day 2, V39-1) pays that day, not this one:
      // this day is settled only when money is on it now; otherwise its hold ends as usual (it was kept a whole run)
      const [o] = await db.select({ paid: schema.orders.paidCents }).from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
      if ((o?.paid ?? 0) > 0) recorded.push(id);
      else release.push(id);
    } else if (r.result === "unavailable") (unavailable.push(id), (lastError = r.error ?? lastError));
    else release.push(id);
  }
  if (!unavailable.length) return { release, recorded, kept: [] };
  const { keep, gone } = await unreadable(unavailable, lastError || "unavailable");
  return { release: [...release, ...gone], recorded, kept: keep };
}

/** The Owner's email while Sola's report cannot be read: at most once a day (staff words only). */
async function alertSolaUnreadable(error: string, now: Date) {
  const subject = "Sola's report could not be read";
  const [recent] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "ops.alert"), sql`${schema.auditLog.after}->>'subject' = ${subject}`, sql`${schema.auditLog.createdAt} > ${new Date(now.getTime() - 24 * 3600_000)}`))
    .limit(1);
  if (recent) return;
  const { alertOwner } = await import("@/lib/ops-alerts");
  await alertOwner(
    subject,
    `Sola's transaction report could not be read before ending payment-link holds (${error.slice(0, 200)}). Holds are kept up to one hour past their end, then released as usual. Please check the Sola API key in Vercel and Sola's status.`,
  );
}

/** Opening an order in Admin: check Sola when money is due and a card page may be out (a link, or Charge card now). */
/**
 * Deep check Nov 30 15:00 C1: before the pay link shows an amount or sends the customer to Sola's card page, an approved
 * Sola sale on this order whose notice never arrived (orders 1094-1098) is looked up and recorded, so nobody is sent to
 * pay the whole amount a second time. Only for an order still waiting for its money (worthSolaCheck). True when a sale
 * was recorded.
 */
export async function recheckSolaBeforePay(orders: { order: Parameters<typeof worthSolaCheck>[0] }[], orderId: number): Promise<boolean> {
  const worth = (await Promise.all(orders.map((d) => worthSolaCheck(d.order).catch(() => false)))).some(Boolean);
  if (!worth) return false;
  const r = await confirmFromSolaQuick(orderId, "pay link opened").catch(() => null);
  return r?.result === "recorded";
}

export async function worthSolaCheck(o: { id: number; status: string; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null }): Promise<boolean> {
  if (!solaCheckReady()) return false;
  if ((o.totalCents ?? o.subtotalCents) + (o.refundDueAgainCents ?? 0) - o.paidCents <= 0 || o.status === "CANCELLED" || o.status === "HOLD") return false;
  if (o.status === "PENDING_PAYMENT") return true;
  const started = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, ["order.staff_card_started", "payment.declined"]), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(o.id))))
    .limit(1);
  return started.length > 0;
}
