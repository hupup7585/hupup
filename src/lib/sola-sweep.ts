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
export const HAND_RECORDED_ORDERS = new Set([94, 97]); // order numbers 1094 and 1097 (Hark, 7:12 PM)
export const LOOK_BACK_DAYS = 14;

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
  const orders = new Map((await db.select({ id: schema.orders.id, status: schema.orders.status, paid: schema.orders.paidCents, total: schema.orders.totalCents }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o]));
  return left
    .map((t) => {
      const id = orderIdFromInvoice(t.invoice)!;
      const o = orders.get(id);
      return { orderId: id, orderNumber: orderNumber(id), refNum: t.refNum, cents: t.amountCents, at: t.at, status: o?.status ?? null, paidCents: o?.paid ?? null, totalCents: o?.total ?? null, handRecorded: HAND_RECORDED_ORDERS.has(id), auto: t.at >= AUTO_FROM && !HAND_RECORDED_ORDERS.has(id) && Boolean(o) && !back.has(t.refNum), givenBack: back.has(t.refNum) };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The list for System status: the last 14 days. */
export async function unrecordedSolaSales(deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date } = {}) {
  const { solaSalesSince } = await import("@/lib/sola-confirm");
  const now = deps.now ?? new Date();
  return unrecordedSales(await solaSalesSince(new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000), { ...deps, now }));
}

/** Record the sales the sweep may record (from AUTO_FROM on, never 1094 / 1097). Never throws. */
export async function sweepSolaSales(source: string, deps: { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; txns?: SolaTxn[] } = {}): Promise<{ recorded: number[]; listed: number; error?: string }> {
  const { solaCheckReady, solaSalesSince, confirmFromSola } = await import("@/lib/sola-confirm");
  if (!solaCheckReady(deps.env ?? process.env)) return { recorded: [], listed: 0, error: "SOLA_API_KEY is not set" };
  try {
    const now = deps.now ?? new Date();
    const since = new Date(Math.max(AUTO_FROM.getTime(), now.getTime() - LOOK_BACK_DAYS * 86_400_000) - 10 * 60_000);
    // the 5-minute Sola watch passes the sales it already read (src/lib/sola-watch.ts)
    const txns = deps.txns ?? (await solaSalesSince(since, { fetcher: deps.fetcher, env: deps.env, now }));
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
