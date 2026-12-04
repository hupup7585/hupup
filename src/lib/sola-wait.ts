import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import type { SolaTxn } from "@/lib/sola-phonepay";

/**
 * Wait for Sola before saying not approved (Abraham, Dec 3, 2026, 3:19 PM ET). Admin switch solaWaitBeforeDeclineOn
 * (Payments, Owner only), Off by default = today: one check after the Sola line hangs up, then the retry line.
 *
 * On: when the first check finds no charge for this try, the caller hears the hold music (no new spoken line) while
 * Sola's approved report is looked at about every 2 seconds, for up to solaWaitBeforeDeclineSeconds (15 to start).
 * Sola's own payment notice for a phone payment counts too (today it is only logged), matched to this try by the same
 * rules as the report (this caller's phone on it, inside this try's time, the order's amount).
 * The moment the charge shows up, the music stops (the call is sent straight to the existing approved step). Only when
 * nothing shows after the whole wait: today's retry line. Before any new try the previous try is looked at once more
 * (as today), so a late approval never leads to a second charge. Same amount rules as today; no new voids.
 * The 15-minute unmatched charges report stays the backup.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

export function solaWaitOn(s: S): boolean {
  return on(s.solaWaitBeforeDeclineOn);
}
export function solaWaitSeconds(s: S): number {
  const n = Number(String(s.solaWaitBeforeDeclineSeconds ?? "15").trim());
  return Number.isInteger(n) && n >= 5 && n <= 60 ? n : 15;
}
export const WAIT_LOOK_EVERY_MS = 2_000;

const NOTICE = "sola-phone-notice:";
const WAIT = "pay-wait:";

/**
 * Sola's notice for a phone payment (Invoice = the caller's phone): kept for the wait (switch On only). Never recorded
 * as a payment here: the waiting try's own check decides, with the report's rules.
 */
export async function keepPhoneNotice(s: S, t: { refNum: string; amountCents: number; invoice: string | null; last4: string | null; cardType: string | null }, at = new Date()): Promise<boolean> {
  if (!solaWaitOn(s) || !t.refNum || !(t.amountCents > 0)) return false;
  const v = JSON.stringify({ ...t, at: at.toISOString() });
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${NOTICE + t.refNum}, ${v}::jsonb, now()) ON CONFLICT (key) DO NOTHING`);
  return true;
}

/** The phone notices of the last hour, as sales (the check matches them to the try). */
export async function recentPhoneNotices(): Promise<SolaTxn[]> {
  const rows = (await db.execute(sql`SELECT value FROM app_settings WHERE key LIKE ${NOTICE + "%"} AND updated_at > now() - interval '1 hour'`)).rows as { value: unknown }[];
  return rows.map((r) => {
    const v = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as Record<string, unknown>;
    return { refNum: String(v.refNum), amountCents: Number(v.amountCents), at: new Date(String(v.at)), invoice: (v.invoice as string | null) ?? null, last4: (v.last4 as string | null) ?? null, cardType: (v.cardType as string | null) ?? null, approved: true };
  });
}

/** Starts the wait for a try once (true = this call started it). */
export async function startWait(attemptId: number, seconds: number, now = Date.now()): Promise<{ started: boolean; until: number }> {
  const until = now + seconds * 1000;
  const r = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${WAIT + attemptId}, ${JSON.stringify({ until, done: false })}::jsonb, now()) ON CONFLICT (key) DO NOTHING RETURNING key`);
  if (r.rows.length) return { started: true, until };
  const st = await waitState(attemptId);
  return { started: false, until: st?.until ?? until };
}

export async function waitState(attemptId: number): Promise<{ until: number; done: boolean } | null> {
  const r = (await db.execute(sql`SELECT value FROM app_settings WHERE key = ${WAIT + attemptId}`)).rows[0] as { value: unknown } | undefined;
  if (!r) return null;
  const v = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as { until: number; done: boolean };
  return { until: Number(v.until), done: Boolean(v.done) };
}

/** Ends the wait (one claim: the first to end it returns true). */
export async function endWait(attemptId: number): Promise<boolean> {
  const r = await db.execute(sql`UPDATE app_settings SET value = jsonb_set(value, '{done}', 'true'::jsonb), updated_at = now() WHERE key = ${WAIT + attemptId} AND (value->>'done') = 'false' RETURNING key`);
  return r.rows.length > 0;
}

export type WaitDeps = {
  fetcher?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** sends the live call to the step (default: Twilio's call update) */
  redirect?: (callSid: string, step: string, params: Record<string, number>) => Promise<void>;
};

async function twilioRedirect(callSid: string, step: string, params: Record<string, number>) {
  const { url } = await import("@/lib/ivr/flow");
  const { getTwilio } = await import("@/lib/twilio-client");
  await getTwilio()?.calls(callSid).update({ url: url(step, params), method: "POST" });
}

/**
 * The background look while the music plays: about every 2 seconds, one look at Sola's report plus the notices. A
 * charge (or anything that is not "nothing yet": unclear, a wrong amount, Sola not answering) ends the wait at once and
 * sends the call to pay-wait-done, which plays the result with the existing lines. The end of the wait does the same.
 */
export async function pollWaitingTry(input: { orderId: number; attemptId: number; callSid: string; n: number; cents: number; until: number }, deps: WaitDeps = {}): Promise<string> {
  const { checkPhonePayTry } = await import("@/lib/sola-phonepay");
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const redirect = deps.redirect ?? twilioRedirect;
  const params = { o: input.orderId, a: input.attemptId, n: input.n };
  for (;;) {
    const st = await waitState(input.attemptId);
    if (!st || st.done) return "ended elsewhere";
    let result = "none";
    try {
      const r = await checkPhonePayTry(input.orderId, input.attemptId, input.cents, { fetcher: deps.fetcher, looks: 1, waitMs: 0, holdDecline: true, extraTxns: await recentPhoneNotices() });
      result = r.held ? "none" : r.result;
    } catch (e) {
      console.error("[sola wait] look failed", (e as Error).message);
    }
    if (result !== "none") {
      if (await endWait(input.attemptId)) await redirect(input.callSid, "pay-wait-done", params).catch((e) => console.error("[sola wait] redirect", (e as Error).message));
      return result;
    }
    if (now() + WAIT_LOOK_EVERY_MS >= input.until) {
      if (await endWait(input.attemptId)) await redirect(input.callSid, "pay-wait-done", params).catch((e) => console.error("[sola wait] redirect", (e as Error).message));
      return "waited";
    }
    await sleep(WAIT_LOOK_EVERY_MS);
  }
}
