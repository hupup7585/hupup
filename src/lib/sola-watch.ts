/*
 * Hark for Abraham, Nov 30, 2026, 11:3x AM ET (order 1098, HU-1098, Sola ref 11229320252, $145.97): an approved Sola
 * payment-link sale again did not reach its order (as 1094, 1096, 1097). No notice from Sola reached the site (no
 * webhook hit, no /paid return in the logs), and the sweep that reads Sola's own report ran only every 3 hours and
 * when staff opened the Orders list or the Dashboard, so the hold was about to release a paid order.
 *
 * The Sola watch runs on every call of the free scheduler (every 5 minutes). It reads Sola's approved sales of the last
 * 24 hours (Sola only, no database) and compares their references with a small list on our free Cloudflare storage
 * (R2). Only when Sola shows a reference of one of our orders that is not on that list does it wake the database and
 * run the same sweep as before (src/lib/sola-sweep.ts): each missing approved sale is recorded once by its Sola
 * reference, for Sola's own amount (never twice: a reference already on an order, in the books, in a notice or in a
 * phone payment is skipped; a sale recorded by hand with its reference is skipped too). Without R2 it runs the sweep
 * only right after a sale (a sale in the last 15 minutes), so the Neon free plan still sleeps.
 */
import type { SolaTxn } from "@/lib/sola-phonepay";

export const WATCH_HOURS = 24;
const KEY = "flags/sola-refs.json";

type Deps = { fetcher?: typeof fetch; env?: Record<string, string | undefined>; now?: Date; store?: RefStore };
export type RefStore = { get(): Promise<string[] | null>; put(refs: string[]): Promise<void> };

/** The list of Sola references already handled, on R2 (null when R2 is not set up or cannot be read). */
const r2Store: RefStore = {
  async get() {
    const { r2Ready, r2Get } = await import("@/lib/r2");
    if (!r2Ready()) return null;
    try {
      const r = await r2Get(KEY);
      if (!r.ok) return r.status === 404 ? [] : null;
      const j = (await r.json()) as { refs?: string[] };
      return Array.isArray(j.refs) ? j.refs.map(String) : [];
    } catch {
      return null;
    }
  },
  async put(refs) {
    const { r2Ready, r2Put } = await import("@/lib/r2");
    if (!r2Ready()) return;
    try {
      await r2Put(KEY, new TextEncoder().encode(JSON.stringify({ refs, at: new Date().toISOString() })), "application/json");
    } catch {
      // the next run tries again; the 3-hourly sweep is still there
    }
  },
};

/** Approved card sales (not voids or refunds) of one of our orders. */
export async function ourSales(txns: SolaTxn[]): Promise<SolaTxn[]> {
  const { isSaleTxn } = await import("@/lib/sola-phonepay");
  const { orderIdFromInvoice } = await import("@/lib/sola");
  return txns.filter((t) => t.approved && t.refNum && t.amountCents > 0 && isSaleTxn(t) && orderIdFromInvoice(t.invoice) !== null);
}

/** One run of the watch. Never throws. */
export async function solaWatch(deps: Deps = {}): Promise<{ sales: number; fresh: string[]; recorded: number[]; woke: boolean; error?: string }> {
  const env = deps.env ?? process.env;
  const { solaCheckReady, solaSalesSince } = await import("@/lib/sola-confirm");
  if (!solaCheckReady(env)) return { sales: 0, fresh: [], recorded: [], woke: false, error: "SOLA_API_KEY is not set" };
  const now = deps.now ?? new Date();
  const store = deps.store ?? r2Store;
  try {
    const txns = await solaSalesSince(new Date(now.getTime() - WATCH_HOURS * 3600_000), { fetcher: deps.fetcher, env, now });
    const ours = await ourSales(txns);
    if (!ours.length) return { sales: 0, fresh: [], recorded: [], woke: false };
    const known = await store.get();
    const fresh = known
      ? ours.filter((t) => !known.includes(t.refNum)).map((t) => t.refNum)
      : ours.filter((t) => t.at.getTime() >= now.getTime() - 15 * 60_000).map((t) => t.refNum); // no R2: right after a sale only
    if (!fresh.length) return { sales: ours.length, fresh: [], recorded: [], woke: false };
    const { sweepSolaSales } = await import("@/lib/sola-sweep");
    const r = await sweepSolaSales("5-minute Sola watch", { fetcher: deps.fetcher, env, now, txns });
    // the list is kept only when the sweep ran without an error, so a failed run is tried again in 5 minutes
    if (!r.error && known) await store.put([...new Set(ours.map((t) => t.refNum))]);
    return { sales: ours.length, fresh, recorded: r.recorded, woke: true, ...(r.error ? { error: r.error } : {}) };
  } catch (e) {
    const error = ((e as Error)?.message ?? String(e)).slice(0, 200);
    console.error("[sola watch]", error);
    return { sales: 0, fresh: [], recorded: [], woke: false, error };
  }
}
