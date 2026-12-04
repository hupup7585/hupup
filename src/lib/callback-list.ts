/*
 * P-B (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): a call back instead of waiting on hold. A caller waiting
 * for a staff person longer than the Admin time hears "To get a call back instead of waiting, press 1." The caller
 * keeps their place: the request is saved on the call with the time the wait started, and the staff dashboard lists
 * the requests in wait order. Staff tap Call Back (their own phone dials the number) and then Called. Never on Shabbos
 * or Yom Tov: the button waits until it is out. Admin "phoneCallbackOffer" (off); every line is a draft.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookingLock } from "@/lib/jewish-calendar";

export const CALLBACK_LINES = ["cb_offer", "cb_which", "cb_saved"] as const;

export type CallbackReq = { phone: string; at: number; since: number; line: string; doneAt?: number; doneBy?: number | null };
export type CallbackRow = CallbackReq & { callSid: string };

/** Seconds of waiting before the offer (Admin "phoneCallbackOfferSeconds", 120 to start; 30 to 900). */
export function callbackOfferSeconds(s: Record<string, unknown>) {
  const n = Math.round(Number(s.phoneCallbackOfferSeconds ?? 120));
  return Number.isFinite(n) && n >= 30 && n <= 900 ? n : 120;
}

/** The staff lines that offer it (Admin "phoneCallbackLines", "4" = customer service to start). */
export function callbackLines(s: Record<string, unknown>): string[] {
  const list = String(s.phoneCallbackLines ?? "4").split(/[\s,]+/).filter((x) => /^[0-9]$/.test(x));
  return list.length ? list : ["4"];
}

/** Shabbos or Yom Tov now (candle lighting to the end, as the phone lines use): no call backs, the list waits. */
export function callbackPaused(s: Record<string, unknown>, at = new Date()) {
  return bookingLock(at, s as never).locked;
}

/** The waiting call backs (not yet called), the longest wait first; the last 14 days. */
export async function callbackList(): Promise<CallbackRow[]> {
  const r = await db.execute(sql`SELECT call_sid, data->'callbackReq' AS req FROM call_sessions WHERE data ? 'callbackReq' AND started_at > now() - interval '14 days'`);
  const rows = (r.rows as { call_sid: string; req: CallbackReq | string }[])
    .map((x) => ({ callSid: x.call_sid, ...(typeof x.req === "string" ? (JSON.parse(x.req) as CallbackReq) : x.req) }))
    .filter((x) => x.phone && !x.doneAt);
  return rows.sort((a, b) => a.since - b.since || a.at - b.at);
}

/** Staff called the caller back: the request leaves the list (kept on the call). */
export async function markCalledBack(callSid: string, userId: number | null) {
  const done = JSON.stringify({ doneAt: Date.now(), doneBy: userId });
  await db.execute(sql`UPDATE call_sessions SET data = jsonb_set(data, '{callbackReq}', (data->'callbackReq') || ${done}::jsonb) WHERE call_sid = ${callSid} AND data ? 'callbackReq'`);
}
