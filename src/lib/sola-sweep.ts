import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderIdFromInvoice } from "@/lib/sola";
import { orderNumber } from "@/lib/order-number";
import type { SolaTxn } from "@/lib/sola-phonepay";

/*
 * Abraham, Nov 29, 2026, 7:12 PM (urgent): "When I finish an order ... It is paid. It always says by orders that it is
 * waiting payment." Approved Sola card sales (staff card page, Charge card now, payment links) did not reach the order
 * (orders 1094 and 1097). Besides the webhook (every hit now logged in Admin > System status) and the order-by-order
 * checks (src/lib/sola-confirm.ts), this sweep reads Sola's own report once and records every approved sale of one of
 * our orders that is not on its order yet, the same way Sola's notice would (Card (Sola), with Sola's reference, never
 * twice). It runs while staff use Admin (the Orders list and the Dashboard, at most every 2 minutes), on the hourly
 * job, and while New booking's card page is open.
 *
 * Sales from before AUTO_FROM are never recorded by the sweep: they are only listed (Admin > System status, "Sola
 * sales not on their order") so Hark can check each one with Abraham. Orders 1094 and 1097 are being recorded by
 * hand by Hark and are never recorded by the sweep.
 */
export const AUTO_FROM = new Date("2026-11-30T00:15:00Z"); // Nov 29, 2026, 7:15 PM ET
/*
 * Hark for Abraham, Nov 30, 2026, 10:13 / 10:21 PM ET ("paid orders stay Awaiting payment"): every approved Sola sale of
 * one of our orders from AUTO_FROM on that is not on its order is recorded by the sweep. Sales from before AUTO_FROM are
 * only listed (Admin > System status) for Hark to record by hand (Hark, Dec 1, 2026: kept as the Nov 29 rule); the
 * hourly job looks back CATCH_UP_DAYS so every one of them is listed. Never a charge, void or refund. Orders being
 * recorded by hand are never recorded by the sweep: 1094 and 1097 (Hark, Nov 29, 7:12 PM), 1100 and 1101 (Nov 30).
 */
export const HAND_RECORDED_ORDERS = new Set([94, 97, 100, 101]); // order numbers 1094, 1097, 1100, 1101
export const LOOK_BACK_DAYS = 14;
export const CATCH_UP_DAYS = 45;
/** Admin > All Settings: solaSweepLookbackDays (1 to 120; CATCH_UP_DAYS, 45, when blank or out of range). */
export async function sweepLookbackDays(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  const v = Math.floor(Number(((await getSettings()) as Record<string, unknown>).solaSweepLookbackDays));
  return Number.isFinite(v) && v >= 1 && v <= 120 ? v : CATCH_UP_DAYS;
}

export type Unrecorded = { orderId: number; orderNumber: string; refNum: string; cents: number; at: Date; status: string | null; paidCents: number | null; totalCents: number | null; handRecorded: boolean; auto: boolean; givenBack?: boolean };

/** Approved Sola sales of our orders whose Sola reference is not recorded anywhere (read-only). */
export async function unrecordedSales(txns: SolaTxn[]): Promise<Unrecorded[]> {
  // V44 (14:58 deep check): only real sales (never a void, a refund or a voided sale shown as money received)
  const { isSaleTxn } = await import("@/lib/sola-phonepay");
  const ours = txns.filter((t) => t.approved && t.refNum && t.amountCents > 0 && isSaleTxn(t) && orderIdFromInvoice(t.invoice));
  if (!ours.length) return [];
  const { refsSeen } = await import("@/lib/sola-confirm");
  const seen = await refsSeen(ours.map((t) => t.refNum));
  const left = ours.filter((t) => !seen.has(t.refNum));
  if (!left.length) return [];
  // W20b (Dec 1, 2026): a sale refunded or voided inside Sola's own site was recorded as paid by the sweep. It is now
  // listed for staff ("Refunded in Sola") and never recorded by itself
  const { givenBackRefs } = await import("@/lib/sola-phonepay");
  const { ourSolaRefunds } = await import("@/lib/sola-confirm");
  const back = givenBackRefs(txns, await ourSolaRefunds(txns));
  const ids = [...new Set(left.map((t) => orderIdFromInvoice(t.invoice)!))];
  // Payments open question PA-14 (Dec 2, 2026): sales from before AUTO_FROM. "list" (the default, today): only listed.
  // "auto": the sweep records them too (never the hand-recorded orders, never a sale given back in Sola). "button":
  // listed, each with the Owner's Record on Order button (recordOldSolaSale).
  const oldMode = await oldSalesMode();
  const orders = new Map((await db.select({ id: schema.orders.id, status: schema.orders.status, paid: schema.orders.paidCents, total: schema.orders.totalCents }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o]));
  return left
    .map((t) => {
      const id = orderIdFromInvoice(t.invoice)!;
      const o = orders.get(id);
      return { orderId: id, orderNumber: orderNumber(id), refNum: t.refNum, cents: t.amountCents, at: t.at, status: o?.status ?? null, paidCents: o?.paid ?? null, totalCents: o?.total ?? null, handRecorded: HAND_RECORDED_ORDERS.has(id), auto: (t.at >= AUTO_FROM || oldMode === "auto") && !HAND_RECORDED_ORDERS.has(id) && Boolean(o) && !back.has(t.refNum), givenBack: back.has(t.refNum) };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** PA-14: Admin's choice for Sola sales from before AUTO_FROM ("list" when unset or unreadable). */
export async function oldSalesMode(): Promise<"list" | "auto" | "button"> {
  try {
    const v = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).oldSolaSalesMode;
    return v === "auto" || v === "button" ? v : "list";
  } catch {
    return "list";
  }
}

/**
 * PA-14 (c): the Owner's Record on Order button for one listed sale. Sola's report is read again; the sale must still be
 * an approved sale of this order that is not recorded anywhere, not on a hand-recorded order and not given back in Sola.
 * It is then recorded exactly as the sweep does (confirmFromSola: Card (Sola), Sola's reference, never twice). Never a
 * charge, void or refund.
 */
export async function recordOldSolaSale(orderId: number, refNum: string, userId: number | null, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; txns?: SolaTxn[] } = {}): Promise<{ ok: boolean; message: string }> {
  if ((await oldSalesMode()) !== "button") return { ok: false, message: "The Record on Order button is switched off in Admin." };
  if (HAND_RECORDED_ORDERS.has(orderId)) return { ok: false, message: `Order Number ${orderNumber(orderId)} is being recorded by hand.` };
  const { solaSalesSince, confirmFromSola, solaCheckReady } = await import("@/lib/sola-confirm");
  if (!deps.txns && !solaCheckReady(deps.env ?? process.env)) return { ok: false, message: "SOLA_API_KEY is not set." };
  const now = deps.now ?? new Date();
  const txns = deps.txns ?? (await solaSalesSince(new Date(now.getTime() - (await sweepLookbackDays()) * 86_400_000), { fetcher: deps.fetcher, env: deps.env, now }));
  const u = (await unrecordedSales(txns)).find((x) => x.refNum === refNum && x.orderId === orderId);
  if (!u) return { ok: false, message: "That sale is already recorded, or Sola no longer lists it for this order." };
  if (u.givenBack) return { ok: false, message: "That sale was refunded or voided in Sola, so it is not recorded as paid." };
  if (u.status === null) return { ok: false, message: "The order was not found." };
  const r = await confirmFromSola(orderId, { source: "Owner: Record on Order (System status)", txns, env: deps.env, now });
  await db.insert(schema.auditLog).values({ userId, action: "sola.old_sale_recorded", entityType: "order", entityId: String(orderId), after: { refNum, result: r.result } });
  return r.result === "recorded" ? { ok: true, message: `Recorded on Order Number ${orderNumber(orderId)}.` } : { ok: false, message: `Not recorded (${r.result}).` };
}

/** The list for System status: the last 14 days. */
export async function unrecordedSolaSales(deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = {}) {
  const { solaSalesSince } = await import("@/lib/sola-confirm");
  const now = deps.now ?? new Date();
  return unrecordedSales(await solaSalesSince(new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000), { ...deps, now }));
}

/** Record the sales the sweep may record (never an order being recorded by hand). Never throws. */
export async function sweepSolaSales(source: string, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; txns?: SolaTxn[]; lookBackDays?: number; timeoutMs?: number } = {}): Promise<{ recorded: number[]; listed: number; error?: string }> {
  const { solaCheckReady, solaSalesSince, confirmFromSola } = await import("@/lib/sola-confirm");
  if (!solaCheckReady(deps.env ?? process.env)) return { recorded: [], listed: 0, error: "SOLA_API_KEY is not set" };
  try {
    const now = deps.now ?? new Date();
    const since = new Date(now.getTime() - (deps.lookBackDays ?? LOOK_BACK_DAYS) * 86_400_000 - 10 * 60_000);
    // the 5-minute Sola watch passes the sales it already read (src/lib/sola-watch.ts)
    const txns = deps.txns ?? (await solaSalesSince(since, { fetcher: deps.fetcher, env: deps.env, now, timeoutMs: deps.timeoutMs }));
    const list = await unrecordedSales(txns);
    // W20b: a sale given back inside Sola is noted once in the activity log (never recorded as paid)
    if (list.some((u) => u.givenBack)) await (await import("@/lib/sola-confirm")).givenBackInSola(txns, source);
    const recorded: number[] = [];
    const failed: number[] = [];
    for (const id of [...new Set(list.filter((u) => u.auto).map((u) => u.orderId))]) {
      const r = await confirmFromSola(id, { source, txns, env: deps.env, now });
      if (r.result === "recorded") recorded.push(id);
      // Deep check Nov 30 15:00 C15: confirmFromSola never throws (a database error comes back "unavailable"); the run
      // says so, so the 5-minute watch does not store these sales as known and tries them again in 5 minutes
      else if (r.result === "unavailable") failed.push(id);
    }
    return { recorded, listed: list.length, ...(failed.length ? { error: `could not record the Sola sale for order(s) ${failed.join(", ")}` } : {}) };
  } catch (e) {
    const error = ((e as Error)?.message ?? String(e)).slice(0, 200);
    console.error(`[sola sweep] ${source}:`, error);
    return { recorded: [], listed: 0, error };
  }
}

let last = 0;
/** While staff use Admin: at most every 2 minutes per server, never waiting more than 5 seconds. */
export async function sweepSoon(source: string) {
  if (Date.now() - last < 2 * 60_000) return;
  last = Date.now();
  await Promise.race([sweepSolaSales(source), new Promise((r) => setTimeout(r, 5000))]).catch(() => undefined);
}
export const resetSweepForTests = () => void (last = 0);

export type RecordedSale = { orderId: number; orderNumber: string; customer: string | null; cents: number; refNum: string; at: Date; source: string; beforeStatus: string | null; afterStatus: string | null };

/**
 * Hark for Abraham, Nov 30, 2026, 10:21 PM: the orders the payment check recorded from Sola's own report (the sweep,
 * the /paid return, the order checks), with the status before and after, for Admin > System status.
 */
export async function recordedFromSola(days = LOOK_BACK_DAYS): Promise<RecordedSale[]> {
  const { sql } = await import("drizzle-orm");
  const rows = (
    await db.execute(sql`SELECT a.entity_id, a.before, a.after, a.created_at, c.name AS customer
      FROM audit_log a LEFT JOIN orders o ON o.id::text = a.entity_id LEFT JOIN customers c ON c.id = o.customer_id
      WHERE a.action = 'payment.sola_report_recorded' AND a.created_at > now() - make_interval(days => ${days})
      ORDER BY a.id DESC LIMIT 200`)
  ).rows as { entity_id: string; before: { status?: string | null } | null; after: { solaRef?: string; cents?: number; source?: string; status?: string | null } | null; created_at: Date | string; customer: string | null }[];
  return rows.map((r) => ({
    orderId: Number(r.entity_id),
    orderNumber: orderNumber(Number(r.entity_id)),
    customer: r.customer,
    cents: Number(r.after?.cents ?? 0),
    refNum: String(r.after?.solaRef ?? ""),
    at: new Date(r.created_at),
    source: String(r.after?.source ?? ""),
    beforeStatus: r.before?.status ?? null,
    afterStatus: r.after?.status ?? null,
  }));
}
