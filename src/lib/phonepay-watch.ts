import { signingSecret } from "@/lib/secret";
import { paymentTiming } from "@/lib/payment-timing";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { easternToDate, endMainPayLeg, isPhonePayInvoice, isSaleTxn, type SolaTxn } from "@/lib/sola-phonepay";
export { isPhonePayInvoice };

/*
 * Sola PhonePay safety (Abraham, Nov 17, 2026, Missing Items 4 and 5, Sola ticket 2026972).
 * Sola's line: PIN# > amount in cents# > 1 > card number# > expiration MMYY# > ZIP# > approved or declined, the ref
 * number, then Sola hangs up. After a decline Sola asks for a NEW amount, so a caller could key any amount. To stop that:
 *  - while the call to Sola is up, Sola's reporting API is checked every second for a charge of this try's amount
 *    (approved or declined) made since the try started; as soon as one shows, the call to Sola is hung up (Twilio REST),
 *    so the caller is back on our line before Sola's amount question;
 *  - no time limit (Abraham, Nov 18, 2026: the 4-minute timer is removed); the Sola hang-up helper (option a) times the
 *    hang-up at the end of Sola's sentence and runs the silence check; if the helper fails, the old timing is used;
 *  - a charge that is not the order total is voided and the Owner emailed (checkPhonePayTry, as before);
 *  - tries per call and declines per caller phone in 24 hours are Admin settings (3 and 5 to start); past the second,
 *    card payment by phone is blocked for that number, the Owner is emailed, and staff can unlock it in Admin.
 * Free: Vercel functions of under a minute each (one 40-second chunk starts the next), Sola's reporting API, Twilio REST.
 */

// Every second (Abraham, Nov 18, 2026)
export const WATCH_INTERVAL_MS = 1000;
export const WATCH_CHUNK_BUDGET_MS = 40_000;

/**
 * Hang-up timing (Abraham, Nov 18, 2026: never cut Sola off mid-sentence). The charge shows in Sola's report about when
 * Sola starts saying the result, so hanging up at once would cut it off.
 *  - Approved: Sola reads the reference number and hangs up by itself; we never hang up.
 *  - Declined: we wait while Sola says the result (Admin setting, seconds, measured on a test call), then hang up
 *    before Sola asks for a new amount.
 */
export function declineHangupMs(s: Record<string, unknown>): number {
  const x = Number(s.phonePayDeclineHangupSeconds);
  return Number.isFinite(x) && x >= 0 && x <= 15 ? Math.round(x * 1000) : 6000;
}
/** Not a hang-up timer: the watcher only stops looking after the longest possible call to Sola (15 minutes) has passed. */
export const WATCH_STOP_MS = 16 * 60_000;
/**
 * Hotline deep check B item 7 / Abraham, Dec 1, 2026, 12:17 PM ET: a caller silent on Sola (no result in Sola's record)
 * is never left there: after this long from when the Sola line joined (or the try started), the watcher hangs up the
 * call to Sola and the try counts as one that did not go through (back to our line, the retry line). Works with or
 * without the hang-up helper. About 3 minutes.
 */
export const SOLA_NO_RESULT_MS = 3 * 60_000;

/** Payments audit (Dec 2, 2026): the minutes above are editable in Admin (Sola PhonePay page), 3 as before; 1 to 14. */
export function solaNoResultMs(s: Record<string, unknown>): number {
  const n = Number(s.phonePaySolaNoResultMinutes);
  return Number.isFinite(n) && n >= 1 && n <= 14 ? Math.round(n * 60_000) : SOLA_NO_RESULT_MS;
}


/** Approved and declined Sola charges between two times (two read-only reports; SOLA_API_KEY stays on the server). */
export async function solaTransactionsBetween(from: Date, to: Date, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<SolaTxn[]> {
  const key = env.SOLA_API_KEY;
  if (!key) throw new Error("Not active yet: SOLA_API_KEY isn't in Vercel.");
  const et = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" }).replace("T", " ");
  const one = async (command: "Report:Approved" | "Report:Declined") => {
    const res = await fetcher("https://x1.cardknox.com/reportjson", {
      method: "POST",
      signal: AbortSignal.timeout(5_000), // phone pass 4 #4: a slow report never holds a watcher chunk past its minute
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xKey: key, xVersion: "5.0.0", xSoftwareName: BUSINESS_NAME, xSoftwareVersion: "1.0", xCommand: command, xBeginDate: et(from), xEndDate: et(to) }),
    });
    const j = (await res.json().catch(() => ({}))) as { xResult?: string; xError?: string; xReportData?: Record<string, string>[] };
    if (j.xResult && j.xResult !== "S") throw new Error(`Sola report: ${j.xError || j.xResult}`);
    return (j.xReportData ?? []).map(
      (r): SolaTxn => ({
        refNum: String(r.xRefNum ?? ""),
        amountCents: Math.round(Number(r.xAmount ?? 0) * 100),
        at: easternToDate(String(r.xEnteredDate ?? "")),
        invoice: r.xInvoice ? String(r.xInvoice) : null,
        last4: (String(r.xMaskedCardNumber ?? "").match(/(\d{4})\s*$/) ?? [])[1] ?? null,
        cardType: r.xCardType ? String(r.xCardType) : null,
        approved: command === "Report:Approved",
        // Deep check Nov 30 W: the kind and void flag, as solaApprovedBetween reads them (a refund is never a payment)
        command: r.xCommand ? String(r.xCommand) : null,
        voided: /^(1|true|yes)$/i.test(String(r.xVoid ?? "")) || /void/i.test(String(r.xStatus ?? "")),
      }),
    );
  };
  const [ok, no] = await Promise.all([one("Report:Approved"), one("Report:Declined")]);
  return [...ok, ...no];
}

export type WatchAttempt = { startedAt: Date; endedAt: Date | null; amountCents: number; result: string | null; solaSeen?: string | null; callerPhone?: string | null; notBefore?: Date | null; bridgedAt?: Date | null };

/**
 * One look while the call to Sola is up: "stop" (the caller is already back, the silence check hung up, or the call to
 * Sola cannot still be up), "approved" / "declined" (a charge of this try's amount since the try started), or "wait".
 * Never a time limit on the call itself (Abraham, Nov 18, 2026).
 */
export function watchDecision(a: WatchAttempt, txns: SolaTxn[], now: Date, used: Set<string> = new Set(), sameAmountElsewhere = false, silenceMs = SOLA_NO_RESULT_MS): "stop" | "approved" | "declined" | "silence" | "wait" {
  if (a.endedAt || a.result || a.solaSeen === "silence") return "stop";
  // Deep check 06:00 M38 (Nov 27, 2026): another caller's charge of the same amount must not cut this call short. Like the
  // payment check (classifyTry): when a charge carries this caller's phone in Sola's Invoice field, only those count;
  // otherwise, while another caller is paying the same amount at the same time, a charge is not certain enough to cut
  // this line on (the payment check after the call still matches the charge as before).
  const phone = (a.callerPhone ?? "").replace(/\D/g, "").slice(-10);
  const invPhone = (t: SolaTxn) => (t.invoice ?? "").replace(/\D/g, "").slice(-10);
  // Extra check HS1 (Nov 27, 2026): a charge from before this call's previous try ended belongs to that try (its decline
  // is never seen again as this try's, which used to hang up every later try during Sola's PIN tones)
  const from = Math.max(a.startedAt.getTime() - 60_000, a.notBefore?.getTime() ?? 0);
  // Deep check Nov 30 W: a refund or voided sale of the same amount is not this caller's charge (it hung up the caller's
  // call to Sola while they were typing the card)
  let mine = txns.filter((t) => isSaleTxn(t) && t.refNum && !used.has(t.refNum) && t.amountCents === a.amountCents && isPhonePayInvoice(t.invoice) && t.at.getTime() >= from);
  const byPhone = Boolean(phone) && mine.some((t) => invPhone(t) === phone);
  if (byPhone) mine = mine.filter((t) => invPhone(t) === phone);
  else if (sameAmountElsewhere) mine = [];
  if (mine.some((t) => t.approved)) return "approved";
  if (mine.length) return "declined";
  if (now.getTime() - a.startedAt.getTime() >= paymentTiming("payWatchStopMinutes") * 60_000) return "stop";
  // item 7: no result for about 3 minutes since the Sola line joined the caller (or since the try started)
  if (now.getTime() - (a.bridgedAt ?? a.startedAt).getTime() >= silenceMs) return "silence";
  return "wait";
}

/** When this call's previous card try ended (its charges are its own), or null for the first try. */
export async function previousTryEnd(a: { id: number; callSid: string; startedAt: Date }): Promise<Date | null> {
  const { desc: d, lt } = await import("drizzle-orm");
  const [prev] = await db
    .select({ endedAt: schema.phonepayAttempts.endedAt })
    .from(schema.phonepayAttempts)
    .where(and(eq(schema.phonepayAttempts.callSid, a.callSid), lt(schema.phonepayAttempts.id, a.id)))
    .orderBy(d(schema.phonepayAttempts.id))
    .limit(1);
  if (!prev) return null;
  // 5 seconds of slack: Sola's times are whole seconds; the earlier try's own charge is always well before its end (the
  // decline, then the 6-second wait, then the payment check)
  const end = prev.endedAt && prev.endedAt < a.startedAt ? prev.endedAt : a.startedAt;
  return new Date(end.getTime() - paymentTiming("payPreviousTrySlackSeconds") * 1000);
}
export const PREVIOUS_TRY_SLACK_MS = 5_000;

/**
 * Another caller's card try of the same amount still going around the same time (deep check 06:00 M38): a try from a
 * different known phone number, not ended, started within 15 minutes of this one.
 */
export async function sameAmountElsewhere(a: { id: number; amountCents: number; startedAt: Date; callerPhone?: string | null }): Promise<boolean> {
  if (!a.callerPhone) return false;
  const { isNotNull, lte, ne } = await import("drizzle-orm");
  const rows = await db
    .select({ id: schema.phonepayAttempts.id })
    .from(schema.phonepayAttempts)
    .where(
      and(
        ne(schema.phonepayAttempts.id, a.id),
        eq(schema.phonepayAttempts.amountCents, a.amountCents),
        isNull(schema.phonepayAttempts.endedAt),
        isNull(schema.phonepayAttempts.result),
        isNotNull(schema.phonepayAttempts.callerPhone),
        ne(schema.phonepayAttempts.callerPhone, a.callerPhone),
        gte(schema.phonepayAttempts.startedAt, new Date(a.startedAt.getTime() - 15 * 60_000)),
        lte(schema.phonepayAttempts.startedAt, new Date(a.startedAt.getTime() + 15 * 60_000)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Hang up the call to Sola: the separate call (with music), or the caller's own Dial leg (direct). */
export async function endSolaLeg(a: { callSid: string; payLegSid: string | null }) {
  if (a.payLegSid) await endMainPayLeg(a.payLegSid);
  try {
    const { getTwilio } = await import("@/lib/twilio-client");
    const c = getTwilio();
    if (!c) return;
    const kids = await c.calls.list({ parentCallSid: a.callSid, status: "in-progress", limit: 5 });
    for (const k of kids) await c.calls(k.sid).update({ status: "completed" }).catch(() => null);
  } catch {
    /* already over */
  }
}

/** Watch one try for up to `budgetMs`; true = still watching (start the next chunk). */
export async function runWatchChunk(
  attemptId: number,
  budgetMs = WATCH_CHUNK_BUDGET_MS,
  deps: { fetcher?: typeof fetch; now?: () => Date; sleep?: (ms: number) => Promise<void>; end?: typeof endSolaLeg; declineWaitMs?: number; helper?: (attemptId: number) => Promise<boolean>; helperOn?: boolean } = {},
): Promise<boolean> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = now().getTime() + budgetMs;
  const { usedSolaRefs } = await import("@/lib/sola-phonepay");
  const { getSettings } = await import("@/lib/settings");
  const settings = await getSettings();
  const declineWait = deps.declineWaitMs ?? declineHangupMs(settings);
  const helperOn = deps.helperOn ?? settings.solaListenOn === true;
  const silenceMs = solaNoResultMs(settings as never);
  // Phone pass 4 #4: stop looking 10 seconds before the chunk's budget ends, so acting on a result (the helper's
  // grace time, the decline wait, the hang-up) still fits in the one-minute function; the next chunk goes on looking
  const lookUntil = budgetMs > 20_000 ? until - 10_000 : until;
  // items 13 / Abraham Dec 1 (6): the order stays held the whole time the caller is on Sola (once per chunk, about a minute)
  {
    const [open] = await db.select({ orderId: schema.phonepayAttempts.orderId, endedAt: schema.phonepayAttempts.endedAt, result: schema.phonepayAttempts.result }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1).catch(() => []);
    if (open?.orderId && !open.endedAt && !open.result) await keepPayHoldWhileTry(open.orderId).catch(() => undefined);
  }
  let silenceNoted = false;
  while (now().getTime() < lookUntil) {
    // Phone pass 4 #3: a database error on one look (a cold start) never stops the watcher: it looks again
    let a: typeof schema.phonepayAttempts.$inferSelect | undefined;
    let d: ReturnType<typeof watchDecision>;
    try {
      [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
      if (!a) return false;
      let txns: SolaTxn[] = [];
      try {
        txns = await solaTransactionsBetween(new Date(a.startedAt.getTime() - 60_000), new Date(now().getTime() + 60_000), deps.fetcher);
      } catch {
        /* Sola could not be checked this time: look again */
      }
      d = watchDecision({ ...a, notBefore: await previousTryEnd(a) }, txns, now(), await usedSolaRefs(txns.map((t) => t.refNum)), await sameAmountElsewhere(a), silenceMs); // HS1
    } catch (e) {
      console.error("[phonepay watch] one look failed; looking again", (e as Error).message);
      await sleep(WATCH_INTERVAL_MS);
      continue;
    }
    if (d === "stop") return false;
    if (d === "silence") {
      // P1 silence fix (Abraham, Dec 3, 2026): the silence check never hangs up a call. No result from Sola for the set
      // minutes is written in the call log once; the watcher goes on looking at Sola's record, and a stuck call ends at
      // the payment call's normal time limit (payDialTimeLimitSeconds)
      if (!silenceNoted) {
        silenceNoted = true;
        const { track } = await import("@/lib/call-journey");
        await track(a.callSid, "step", `Payment watch: no result from Sola for ${Math.round(silenceMs / 60_000)} minutes (try ${a.tryNumber ?? "?"}); still looking (the call is not hung up)`, { attempt: attemptId });
      }
      await sleep(WATCH_INTERVAL_MS);
      continue;
    }
    if (d !== "wait") {
      await db.update(schema.phonepayAttempts).set({ solaSeen: d }).where(eq(schema.phonepayAttempts.id, attemptId));
      // In the call log (Abraham, Nov 22, 2026: the retry check): what the watcher saw in Sola, and when
      const { track } = await import("@/lib/call-journey");
      await track(a.callSid, "step", `Payment watch: Sola shows ${d} (try ${a.tryNumber ?? "?"}); hanging up the Sola line`, { attempt: attemptId, solaSeen: d });
      // Option a: the helper hangs up about half a second after Sola stops talking (approved or declined)
      if (helperOn && (await (deps.helper ?? tellHelper)(attemptId))) {
        if (await helperHungUpWithin(attemptId, HELPER_GRACE_MS, now, sleep)) return false;
        console.error("[phonepay watch] the helper did not hang up in time; using the set seconds instead");
        if (d === "approved") return false; // Sola hangs up by itself after reading the reference number
        await (deps.end ?? endSolaLeg)({ callSid: a.callSid, payLegSid: a.payLegSid });
        return false;
      }
      // Option c (no helper, or it failed): Approved: Sola reads the reference number and hangs up by itself, so it is never cut off
      if (d === "approved") return false;
      // Declined: let Sola finish saying the result, then hang up before it asks for a new amount
      if (d === "declined") await sleep(declineWait);
      await (deps.end ?? endSolaLeg)({ callSid: a.callSid, payLegSid: a.payLegSid });
      await track(a.callSid, "step", `Payment watch: Sola line hung up after ${d} (try ${a.tryNumber ?? "?"})`, { attempt: attemptId });
      return false;
    }
    await sleep(WATCH_INTERVAL_MS);
  }
  const { track } = await import("@/lib/call-journey");
  const [still] = await db.select({ callSid: schema.phonepayAttempts.callSid, tryNumber: schema.phonepayAttempts.tryNumber }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  if (still) await track(still.callSid, "step", `Payment watch: still waiting for Sola (try ${still.tryNumber ?? "?"}); nothing in Sola's record yet`, { attempt: attemptId });
  return true;
}

/* ---- Sola hang-up helper (Abraham, Nov 18, 2026, option a) ---- */

/** The helper on our free Cloudflare account (workers.dev address; no DNS). */
export const LISTEN_HOST_DEFAULT = "hupup-sola-listen.hupup-attractions.workers.dev";
/** Deep check Dec 2 item 24: SOLA_LISTEN_HOST in Vercel moves the helper without a code change (a bare host name only). */
export const listenHost = (env: Record<string, string | undefined> = process.env) => {
  const h = String(env.SOLA_LISTEN_HOST ?? "").trim().toLowerCase();
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : LISTEN_HOST_DEFAULT;
};
export const LISTEN_HOST = LISTEN_HOST_DEFAULT;
/** How long the watcher waits for the helper's hang-up before falling back to option c. */
export const HELPER_GRACE_MS = 15_000;
/** "About half a second" of no Sola voice = the end of Sola's sentence. */
export const HELPER_PAUSE_MS = 500;

/** P1 item 4 (Abraham, Dec 3, 2026): which payment steps the helper listens on (Admin solaListenSteps; all three to start). */
export type ListenStep = "direct" | "music" | "backup";
export function listenSteps(s: Record<string, unknown>): ListenStep[] {
  const raw = String(s.solaListenSteps ?? "direct,music,backup");
  const out = raw.split(",").map((x) => x.trim()).filter((x): x is ListenStep => x === "direct" || x === "music" || x === "backup");
  return [...new Set(out)];
}
/** The helper listens on this step: switch On and the step chosen in Admin. */
export function listenOn(s: Record<string, unknown>, step: ListenStep): boolean {
  return (s.solaListenOn === true || s.solaListenOn === "true") && listenSteps(s).includes(step);
}
/** P1 item 4: the longest time the helper listens to one call to Sola (Admin, 10 minutes to start, 1 to 30). */
export function listenMaxMinutes(s: Record<string, unknown>): number {
  const n = Number(String(s.solaListenMaxMinutes ?? "10").trim());
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : 10;
}
/** P1 item 4: the pause after Sola stops talking before the hang-up (Admin, 500 ms to start, 200 to 3000). */
export function listenPauseMs(s: Record<string, unknown>): number {
  const n = Number(String(s.solaListenPauseMs ?? String(HELPER_PAUSE_MS)).trim());
  return Number.isInteger(n) && n >= 200 && n <= 3000 ? n : HELPER_PAUSE_MS;
}

export function silenceSeconds(s: Record<string, unknown>): number {
  const x = Math.floor(Number(s.phonePaySilenceSeconds));
  return x >= 5 && x <= 120 ? x : 20;
}

const signFor = (scope: string, attemptId: number) => createHmac("sha256", signingSecret()).update(`${scope}:${attemptId}`).digest("hex").slice(0, 32);
const same = (a: string, b: string | null) => Boolean(b) && a.length === (b ?? "").length && timingSafeEqual(Buffer.from(a), Buffer.from(b ?? ""));
/** Our signed addresses the helper calls: "hangup" (the result is in and Sola stopped talking) or "silence". */
// Sola word listener (solaWordsOn, Off): "words" (one stretch of Sola's side to turn into words) and "heard" (Sola said
// approved or declined: hang up now), each signed for this try only
export const helperUrl = (attemptId: number, what: "hangup" | "silence" | "words" | "heard") => `${config.baseUrl()}/api/voice-watch/sola-listen?a=${attemptId}&do=${what}&s=${signFor(`sola-listen-${what}`, attemptId)}`;
export const verifyHelper = (attemptId: number, what: string, s: string | null) => ["hangup", "silence", "words", "heard"].includes(what) && attemptId > 0 && same(signFor(`sola-listen-${what}`, attemptId), s);

/**
 * The helper's key for one try (deep check Nov 27, item 18): HMAC-SHA256 of "sola-listen:<try>" with SOLA_LISTEN_KEY
 * (the same value as the Worker secret LISTEN_KEY). The Worker refuses any /stream or /result address without it.
 * Null when SOLA_LISTEN_KEY is not set (24+ characters): the helper is then not used and the watcher's own timing is
 * (option c), so a payment call is never left waiting on it.
 */
export function listenKey(attemptId: number, env: Record<string, string | undefined> = process.env): string | null {
  const k = env.SOLA_LISTEN_KEY;
  if (!k || k.length < 24) return null;
  return createHmac("sha256", k).update(`sola-listen:${attemptId}`).digest("hex").slice(0, 32);
}

/**
 * TwiML: send the audio of the call to Sola to the helper (Twilio Media Streams, about 1 cent per payment call,
 * approved by Abraham). `solaTrack`: "inbound" on our separate call to Sola (Sola is who answered), "outbound" on the
 * caller's own call (Sola's voice is what we send to the caller). Never recorded; the helper only measures loudness.
 */
export async function startSolaListen(vr: { start: () => { stream: (a: Record<string, unknown>) => { parameter: (p: { name: string; value: string }) => unknown } } }, attemptId: number, solaTrack: "inbound" | "outbound", s: Record<string, unknown>) {
  // P1 item 3: the try's key comes from the key that changes by itself (sola-listen-key). Without a key the Worker
  // refuses the stream (Twilio only logs it; the call goes on) and the watcher's own timing is used. The stream is still
  // started so the later <Stop><Stream> by name always has one to stop.
  const key = await (await import("@/lib/sola-listen-key")).currentTryKey(attemptId).catch(() => null);
  const stream = vr.start().stream({ url: `wss://${listenHost()}/stream/${attemptId}/${key ?? "0".repeat(32)}`, track: "both_tracks", name: `sola-${attemptId}` });
  stream.parameter({ name: "hangup", value: helperUrl(attemptId, "hangup") });
  stream.parameter({ name: "silence", value: helperUrl(attemptId, "silence") });
  stream.parameter({ name: "solaTrack", value: solaTrack });
  stream.parameter({ name: "pauseMs", value: String(listenPauseMs(s)) });
  stream.parameter({ name: "silenceSec", value: String(silenceSeconds(s)) });
  stream.parameter({ name: "maxSec", value: String(listenMaxMinutes(s) * 60) });
  // Sola word listener (Abraham, Dec 3, 2026, 7:58 PM ET; solaWordsOn, Off): only with the switch on does the helper
  // send Sola's side to be turned into words; Off, the stream is exactly today's
  if (s.solaWordsOn === true || s.solaWordsOn === "true") {
    stream.parameter({ name: "words", value: "1" });
    stream.parameter({ name: "wordsUrl", value: helperUrl(attemptId, "words") });
    stream.parameter({ name: "heard", value: helperUrl(attemptId, "heard") });
    const pause = Number(String(s.solaWordsRefPauseMs ?? "1000"));
    const wait = Number(String(s.solaWordsRefWaitSeconds ?? "15"));
    stream.parameter({ name: "refPauseMs", value: String(Number.isInteger(pause) && pause >= 300 && pause <= 5000 ? pause : 1000) });
    stream.parameter({ name: "refWaitSec", value: String(Number.isInteger(wait) && wait >= 5 && wait <= 60 ? wait : 15) });
  }
}

/** Tell the helper Sola's record shows the result; true = it is listening to this call and will hang up. */
export async function tellHelper(attemptId: number, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  // P1 item 3: the key that changes by itself (none = the helper can't be listening)
  const key = env === process.env ? await (await import("@/lib/sola-listen-key")).currentTryKey(attemptId).catch(() => null) : listenKey(attemptId, env);
  if (!key) return false; // no key: the helper can't be listening; the watcher's own timing is used
  try {
    const r = await fetcher(`https://${listenHost()}/result/${attemptId}/${key}`, { method: "POST", signal: AbortSignal.timeout(3000) });
    const j = (await r.json().catch(() => ({}))) as { listening?: boolean };
    return r.ok && j.listening === true;
  } catch {
    return false;
  }
}

async function helperHungUpWithin(attemptId: number, ms: number, now: () => Date, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  const until = now().getTime() + ms;
  while (now().getTime() < until) {
    const [a] = await db.select({ h: schema.phonepayAttempts.helperEndedAt, e: schema.phonepayAttempts.endedAt }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
    if (!a || a.h || a.e) return true;
    await sleep(500);
  }
  return false;
}

/** The helper says: the result is in and Sola has stopped talking. Hang up only if Sola's record really shows a result. */
export async function helperHangup(attemptId: number, end: typeof endSolaLeg = endSolaLeg): Promise<{ hungUp: boolean }> {
  const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  if (!a || a.endedAt || a.helperEndedAt || !["approved", "declined"].includes(a.solaSeen ?? "")) return { hungUp: false };
  await db.update(schema.phonepayAttempts).set({ helperEndedAt: new Date() }).where(eq(schema.phonepayAttempts.id, attemptId));
  await end({ callSid: a.callSid, payLegSid: a.payLegSid });
  return { hungUp: true };
}

/**
 * Silence check (Abraham, Nov 18, 2026; P1 fix Dec 3, 2026): no Sola voice, no key tones and no result for the set
 * seconds. Check Sola's record one more time: a result is used (the helper then hangs up at the end of Sola's
 * sentence). Still nothing: NOTHING is hung up (Abraham: "the silence check must never hang up a call"); the helper
 * looks again after the same silence, and a stuck call ends at the payment call's normal time limit.
 */
export async function helperSilence(attemptId: number, deps: { fetcher?: typeof fetch; end?: typeof endSolaLeg; now?: Date } = {}): Promise<{ result: "approved" | "declined" | null }> {
  const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  if (!a || a.endedAt || a.result || a.helperEndedAt) return { result: null };
  if (a.solaSeen === "approved" || a.solaSeen === "declined") return { result: a.solaSeen };
  const now = deps.now ?? new Date();
  let txns: SolaTxn[] = [];
  try {
    txns = await solaTransactionsBetween(new Date(a.startedAt.getTime() - 60_000), new Date(now.getTime() + 60_000), deps.fetcher);
  } catch {
    /* Sola could not be checked: no result (the payment check on our line looks again) */
  }
  const { usedSolaRefs } = await import("@/lib/sola-phonepay");
  const d = watchDecision({ ...a, notBefore: await previousTryEnd(a) }, txns, now, await usedSolaRefs(txns.map((t) => t.refNum)), await sameAmountElsewhere(a));
  if (d === "approved" || d === "declined") {
    await db.update(schema.phonepayAttempts).set({ solaSeen: d }).where(eq(schema.phonepayAttempts.id, attemptId));
    return { result: d };
  }
  return { result: null }; // never a hang-up here (P1 silence fix)
}

/** The signed address of the watcher for one try (only our server can start it). */
const sign = (attemptId: number) => createHmac("sha256", signingSecret()).update(`phonepay-watch:${attemptId}`).digest("hex").slice(0, 32);
export const watchUrl = (attemptId: number) => `${config.baseUrl()}/api/voice-watch/phonepay?a=${attemptId}&s=${sign(attemptId)}`;
export function verifyWatch(attemptId: number, s: string | null): boolean {
  if (!attemptId || !s) return false;
  const want = Buffer.from(sign(attemptId));
  const got = Buffer.from(s);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Start the watcher for a try without delaying the caller (a quick request to our own watcher address). */
export async function startPayWatch(attemptId: number) {
  if (process.env.VITEST) return; // tests call runWatchChunk directly
  const kick = () => fetch(watchUrl(attemptId), { method: "POST" }).then(() => undefined).catch((e) => console.error("[phonepay watch] could not start", (e as Error).message));
  try {
    const { after } = await import("next/server");
    after(kick);
  } catch {
    await kick(); // outside a request (tests, scripts)
  }
}

/* ---- Limits (Admin settings) ---- */

export function phonePayLimits(s: Record<string, unknown>): { triesPerCall: number; declinesPerDay: number; callsPerDay: number } {
  const n = (v: unknown, d: number) => {
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x >= 1 && x <= 20 ? x : d;
  };
  return { triesPerCall: n(s.phonePayTriesPerCall, 6), declinesPerDay: n(s.phonePayDeclinesPerDay, 5), callsPerDay: n(s.phonePayCallsPerDay, 5) };
}

const NOT_PAID = ["declined", "wrong_amount_voided", "wrong_amount_not_voided"];

/** Card tries that did not go through from this phone in the card block window (24 hours unless changed, item 61). */
export async function declinesLast24h(phone: string, now = new Date()): Promise<number> {
  const hours = await (await import("@/lib/phonepay-safety")).blockHoursNow();
  const rows = await db
    .select({ id: schema.phonepayAttempts.id })
    .from(schema.phonepayAttempts)
    .where(and(eq(schema.phonepayAttempts.callerPhone, phone), gte(schema.phonepayAttempts.startedAt, new Date(now.getTime() - hours * 3600_000)), inArray(schema.phonepayAttempts.result, NOT_PAID)));
  return rows.length;
}

/**
 * Calls with card tries from this phone in the last 24 hours, not counting this call (Abraham, Nov 18, 2026: up to 5
 * calls with card tries per caller number in 24 hours, replacing 5 declines).
 */
export async function cardCallsLast24h(phone: string, exceptCallSid: string, now = new Date()): Promise<number> {
  const hours = await (await import("@/lib/phonepay-safety")).blockHoursNow(); // item 61: the window is editable
  const rows = await db
    .select({ callSid: schema.phonepayAttempts.callSid })
    .from(schema.phonepayAttempts)
    .where(and(eq(schema.phonepayAttempts.callerPhone, phone), gte(schema.phonepayAttempts.startedAt, new Date(now.getTime() - hours * 3600_000))));
  return new Set(rows.map((r) => r.callSid).filter((c) => c !== exceptCallSid)).size;
}

/** A new call's first card try: block the number once it already had the limit of calls with card tries. */
export async function blockIfTooManyCalls(phone: string | null | undefined, callSid: string, limit: number, orderLabel: string, now = new Date()): Promise<boolean> {
  if (!phone) return false;
  if (await isPhonePayBlocked(phone)) return true;
  const n = await cardCallsLast24h(phone, callSid, now);
  if (n < limit) return false;
  await db.insert(schema.phonepayBlocks).values({ phone, declines: n });
  const hours = await (await import("@/lib/phonepay-safety")).blockHoursNow();
  await emailBlocked(phone, `${n} calls with card payment tries in the last ${hours} hours (${orderLabel})`);
  return true;
}

async function emailBlocked(phone: string, why: string) {
  const to = config.adminEmail();
  if (!to) return;
  if (!(await (await import("@/lib/phonepay-safety")).failEmailOnNow("blocked"))) return; // item 61
  const { sendEmail } = await import("@/lib/notify");
  const { formatPhone } = await import("@/lib/phone");
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("card_blocked", 
    to,
    `Hup Up Attractions: card payment by phone blocked for ${formatPhone(phone)}`,
    `${formatPhone(phone)} had ${why}. Card payment by phone is now blocked for this number; the caller is offered the payment link instead.\n\nThe secretary can unlock it here: ${config.baseUrl()}/admin/phone/card-blocks`,
  ).catch(() => null);
}

export async function isPhonePayBlocked(phone: string | null | undefined): Promise<boolean> {
  if (!phone) return false;
  const [b] = await db.select({ id: schema.phonepayBlocks.id }).from(schema.phonepayBlocks).where(and(eq(schema.phonepayBlocks.phone, phone), isNull(schema.phonepayBlocks.unlockedAt))).limit(1);
  return Boolean(b);
}

/** After a try that did not go through: block the number once it reaches the limit, and email the Owner. */
export async function blockIfTooManyDeclines(phone: string | null | undefined, limit: number, orderLabel: string, now = new Date()): Promise<boolean> {
  if (!phone) return false;
  if (await isPhonePayBlocked(phone)) return true;
  const n = await declinesLast24h(phone, now);
  if (n < limit) return false;
  await db.insert(schema.phonepayBlocks).values({ phone, declines: n });
  const to = config.adminEmail();
  const hours = await (await import("@/lib/phonepay-safety")).blockHoursNow();
  if (to && (await (await import("@/lib/phonepay-safety")).failEmailOnNow("blocked"))) {
    const { sendEmail } = await import("@/lib/notify");
    const { formatPhone } = await import("@/lib/phone");
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("card_blocked", 
      to,
      `Hup Up Attractions: card payment by phone blocked for ${formatPhone(phone)}`,
      `${formatPhone(phone)} had ${n} card payments by phone that did not go through in the last ${hours} hours (${orderLabel}). Card payment by phone is now blocked for this number; the caller is offered the payment link instead.\n\nTo unlock it: ${config.baseUrl()}/admin/phone/card-blocks`,
    ).catch(() => null);
  }
  return true;
}

export async function blockedNumbers() {
  return db.select().from(schema.phonepayBlocks).where(isNull(schema.phonepayBlocks.unlockedAt)).orderBy(desc(schema.phonepayBlocks.blockedAt));
}

export async function unlockNumber(id: number, userId: number | null) {
  await db.update(schema.phonepayBlocks).set({ unlockedAt: new Date(), unlockedBy: userId }).where(and(eq(schema.phonepayBlocks.id, id), isNull(schema.phonepayBlocks.unlockedAt)));
}

/**
 * Hotline deep check B item 13 / Abraham, Dec 1, 2026 (6): while a card try is open, the order's payment hold never runs
 * out under the caller: a hold still running is kept at least the phone hold minutes from now (never shortened, never
 * brought back once ended: an ended hold is checked again before the next try, renewPaymentHold).
 */
export async function keepPayHoldWhileTry(orderId: number) {
  const { getPaymentGroup } = await import("@/lib/orders");
  const { linkHoldMinutes } = await import("@/lib/settings");
  const { sql } = await import("drizzle-orm");
  const group = await getPaymentGroup(orderId);
  const ids = group?.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id) ?? [];
  if (!ids.length) return;
  const until = new Date(Date.now() + (await linkHoldMinutes("phone")) * 60_000);
  await db
    .update(schema.orders)
    .set({ holdExpiresAt: sql`GREATEST(${schema.orders.holdExpiresAt}, ${until.toISOString()}::timestamptz)` })
    .where(and(inArray(schema.orders.id, ids), eq(schema.orders.status, "PENDING_PAYMENT"), sql`${schema.orders.holdExpiresAt} > now()`));
}
