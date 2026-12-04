import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";

/**
 * Sola word listener (Problem 1, late phone charge). Abraham approved the design Dec 3, 2026, 7:58 PM ET.
 * Admin switch solaWordsOn (/admin/phone/phonepay, Owner only), Off by default = today exactly.
 *
 * The Sola listening helper (cloudflare/sola-listen-worker.js, solaListenOn) sends us each stretch of SOLA'S SIDE of
 * the call only (never the caller's side; stretches with key tones are dropped there and never sent). Here it is
 * turned into words with Google Speech-to-Text (the existing key, V1, data logging off: Abraham, Nov 16/17, 2026;
 * about $0.024 a minute after the first 60 free minutes a month, each request counted as at least 15 seconds).
 * Only the result word and the reference number's digits leave this file: the words themselves are never stored
 * or logged, and a run of 13 or more digits (could be a card number) makes the whole stretch count for nothing.
 *
 *  - Sola says "declined": the Sola call is hung up at once (before Sola offers to enter the card again); the caller
 *    hears today's decline flow (the retry lines), with no wait for Sola's record.
 *  - Sola says "approved" and reads the reference number: the Sola call is hung up right after the number; the number
 *    is saved on the try; the caller hears today's approved line (the number is not repeated). When Sola's report does
 *    not show the charge yet, the try is recorded as paid with the heard number, and the safety check below matches it.
 *  - Safety check: the heard number and amount are matched against Sola's report. A different amount, or no record by
 *    the end of the check window (solaWordsCheckMinutes, 15), emails the Owner. Never a void, refund or charge.
 *  - Anything else (no words, unclear, slow, failed, switch Off): nothing happens here, today's flow decides.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

export function solaWordsOn(s: S): boolean {
  return on(s.solaWordsOn) && on(s.solaListenOn);
}

/** The words Sola says, from Admin (comma-separated); today's Sola wording to start. */
export function solaWordLists(s: S): { approved: string[]; declined: string[] } {
  const list = (v: unknown, d: string) =>
    String(v ?? "").trim() === ""
      ? d.split(",").map((w) => w.trim())
      : String(v)
          .split(",")
          .map((w) => w.trim().toLowerCase())
          .filter((w) => w.length >= 3 && w.length <= 40)
          .slice(0, 10);
  return { approved: list(s.solaWordsApproved, "approved"), declined: list(s.solaWordsDeclined, "declined,denied,not approved") };
}

/** Pause after the reference number before hanging up (ms), and how long to wait for the number after "approved" (s). */
export function refPauseMs(s: S): number {
  const n = Number(String(s.solaWordsRefPauseMs ?? "1000").trim());
  return Number.isInteger(n) && n >= 300 && n <= 5000 ? n : 1000;
}
export function refWaitSeconds(s: S): number {
  const n = Number(String(s.solaWordsRefWaitSeconds ?? "15").trim());
  return Number.isInteger(n) && n >= 5 && n <= 60 ? n : 15;
}
export function checkMinutes(s: S): number {
  const n = Number(String(s.solaWordsCheckMinutes ?? "15").trim());
  return Number.isInteger(n) && n >= 5 && n <= 120 ? n : 15;
}

const NUMBER_WORDS: Record<string, string> = { zero: "0", oh: "0", o: "0", one: "1", two: "2", to: "2", too: "2", three: "3", four: "4", for: "4", five: "5", six: "6", seven: "7", eight: "8", ate: "8", nine: "9" };
const has = (text: string, phrase: string) => new RegExp(`(^|[^a-z])${phrase.replace(/[^a-z ]/g, "").replace(/ /g, "\\s+")}([^a-z]|$)`).test(text);

/** Digits spoken in a piece of words (figures or number words), in order. */
export function spokenDigits(text: string): string {
  return text
    .toLowerCase()
    .split(/[\s,.-]+/)
    .map((w) => (/^\d+$/.test(w) ? w : (NUMBER_WORDS[w] ?? "")))
    .join("");
}

/**
 * What one stretch of Sola's words says: the result word, and the reference number's digits (the digits after
 * "reference"; once approved was heard (`after`), every digit in the stretch). Declined words are looked for first
 * ("not approved" is a decline). A run of 13+ digits (could be a card number) = nothing at all.
 */
export function parseSolaWords(transcript: string, lists: { approved: string[]; declined: string[] }, after = false): { word: "approved" | "declined" | null; digits: string } {
  const t = transcript.toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return { word: null, digits: "" };
  if (spokenDigits(t).length >= 13 || (t.match(/[\d\s-]+/g) ?? []).some((run) => run.replace(/\D/g, "").length >= 13)) return { word: null, digits: "" };
  const declined = lists.declined.some((w) => has(t, w));
  const approved = !declined && lists.approved.some((w) => has(t, w) && !has(t, `not ${w}`));
  const word = declined ? "declined" : approved ? "approved" : null;
  if (word === "declined") return { word, digits: "" };
  const i = t.search(/reference|ref\b|confirmation/);
  const digits = i >= 0 ? spokenDigits(t.slice(i)) : after ? spokenDigits(t) : "";
  return { word, digits: word === "approved" || after ? digits : "" };
}

/** Google Speech-to-Text for one stretch of phone audio (mu-law, 8 kHz). Same settings as today's speech typing. */
export async function recognizeMulaw(audioB64: string, hints: string[], fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<string> {
  const key = env.GOOGLE_STT_API_KEY || env.GOOGLE_TTS_API_KEY;
  if (!key) throw new Error("no speech key");
  const res = await fetcher(`https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config: { encoding: "MULAW", sampleRateHertz: 8000, languageCode: "en-US", model: "phone_call", useEnhanced: false, speechContexts: [{ phrases: hints.slice(0, 50) }] }, audio: { content: audioB64 } }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`speech answered ${res.status}`);
  const j = (await res.json()) as { results?: { alternatives?: { transcript?: string }[] }[] };
  return (j.results ?? []).map((r) => r.alternatives?.[0]?.transcript ?? "").join(" ");
}

const MAX_AUDIO_B64 = Math.ceil((16 * 8000 * 4) / 3) + 8; // 16 s of phone audio at most

async function openTry(attemptId: number) {
  const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, attemptId)).limit(1);
  return a && !a.endedAt && !a.result && !a.helperEndedAt ? a : null;
}

/** One stretch of Sola's side from the helper: its result word and reference digits (nothing kept). */
export async function solaWordsSegment(attemptId: number, body: { audio?: unknown; after?: unknown }, deps: { fetcher?: typeof fetch; settings?: S } = {}): Promise<{ word: "approved" | "declined" | null; digits: string }> {
  const none = { word: null, digits: "" } as const;
  const s = deps.settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as S);
  if (!solaWordsOn(s)) return none;
  const audio = typeof body.audio === "string" ? body.audio : "";
  if (!audio || audio.length > MAX_AUDIO_B64 || !/^[A-Za-z0-9+/]+=*$/.test(audio)) return none;
  if (!(await openTry(attemptId))) return none;
  const lists = solaWordLists(s);
  try {
    const text = await recognizeMulaw(audio, [...lists.approved, ...lists.declined, "reference number"], deps.fetcher);
    return parseSolaWords(text, lists, body.after === 1 || body.after === "1");
  } catch (e) {
    console.error("[sola words] speech not available; today's way decides", (e as Error).message);
    return none;
  }
}

const HEARD = "sola-heard:";
const CHECK = "sola-heard-check:";
export type Heard = { word: "approved" | "declined"; ref: string | null; at: string };

export async function heardFor(attemptId: number): Promise<Heard | null> {
  const r = (await db.execute(sql`SELECT value FROM app_settings WHERE key = ${HEARD + attemptId}`)).rows[0] as { value: unknown } | undefined;
  if (!r) return null;
  return (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as Heard;
}

/**
 * The helper heard Sola's result: save it on the try (once), write it on the order's activity, and hang up the Sola
 * call now (declined: before Sola's offer to enter the card again; approved: right after the reference number).
 */
export async function solaHeard(attemptId: number, body: { word?: unknown; ref?: unknown }, deps: { end?: (a: { callSid: string; payLegSid: string | null }) => Promise<void>; settings?: S } = {}): Promise<{ hungUp: boolean }> {
  const s = deps.settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as S);
  if (!solaWordsOn(s)) return { hungUp: false };
  const word = body.word === "approved" || body.word === "declined" ? body.word : null;
  const ref = typeof body.ref === "string" && /^\d{4,20}$/.test(body.ref) ? body.ref : null;
  if (!word || (word === "approved" && !ref)) return { hungUp: false };
  const a = await openTry(attemptId);
  if (!a) return { hungUp: false };
  const v: Heard = { word, ref: word === "approved" ? ref : null, at: new Date().toISOString() };
  const saved = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${HEARD + attemptId}, ${JSON.stringify(v)}::jsonb, now()) ON CONFLICT (key) DO NOTHING RETURNING key`);
  if (!saved.rows.length) return { hungUp: false };
  await db.update(schema.phonepayAttempts).set({ helperEndedAt: new Date() }).where(eq(schema.phonepayAttempts.id, attemptId));
  if (a.orderId) await db.insert(schema.auditLog).values({ userId: null, action: "order.sola_heard", entityType: "order", entityId: String(a.orderId), after: { attempt: attemptId, word, ref: v.ref } });
  const { track } = await import("@/lib/call-journey");
  await track(a.callSid, "step", `Sola word listener: Sola said ${word}${v.ref ? ` (reference number ${v.ref})` : ""} (try ${a.tryNumber ?? "?"}); hanging up the Sola line`, { attempt: attemptId }).catch(() => undefined);
  const { endSolaLeg } = await import("@/lib/phonepay-watch");
  await (deps.end ?? endSolaLeg)({ callSid: a.callSid, payLegSid: a.payLegSid });
  return { hungUp: true };
}

/** A try paid on Sola's spoken approval: the safety check is due (matched against Sola's report). */
export async function queueHeardCheck(attemptId: number, s: S, now = Date.now()) {
  const v = { due: now + checkMinutes(s) * 60_000, done: false };
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${CHECK + attemptId}, ${JSON.stringify(v)}::jsonb, now()) ON CONFLICT (key) DO NOTHING`);
}

/**
 * The safety check (while in use, about every 10 minutes, and after each call): every try paid on Sola's spoken
 * approval is matched against Sola's report by the heard reference number and the amount. Matched: done. A different
 * amount, or no record by the end of the window: the Owner is emailed (the phone payment check alert). Never a void,
 * refund or charge; the payment on the order stays as recorded for the Owner to decide.
 */
export async function runHeardChecks(deps: { fetcher?: typeof fetch; now?: Date; mail?: (subject: string, text: string) => Promise<void> } = {}): Promise<{ matched: number; emailed: number }> {
  const now = deps.now ?? new Date();
  const rows = (await db.execute(sql`SELECT key, value FROM app_settings WHERE key LIKE ${CHECK + "%"} AND (value->>'done') = 'false'`)).rows as { key: string; value: unknown }[];
  let matched = 0;
  let emailed = 0;
  if (!rows.length) return { matched, emailed };
  const mail =
    deps.mail ??
    (async (subject: string, text: string) => {
      const to = config.adminEmail();
      if (to) await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("phone_payment_check", to, subject, text).catch(() => null);
    });
  const { solaApprovedBetween } = await import("@/lib/sola-phonepay");
  const { orderNumber } = await import("@/lib/order-number");
  for (const r of rows) {
    const id = Number(r.key.slice(CHECK.length));
    const v = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as { due: number; done: boolean };
    const [a] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, id)).limit(1);
    const heard = await heardFor(id);
    const finish = async (outcome: string) => db.execute(sql`UPDATE app_settings SET value = jsonb_set(jsonb_set(value, '{done}', 'true'::jsonb), '{outcome}', ${JSON.stringify(outcome)}::jsonb), updated_at = now() WHERE key = ${r.key}`);
    if (!a || !heard?.ref) {
      await finish("no try");
      continue;
    }
    let txns: Awaited<ReturnType<typeof solaApprovedBetween>> | null = null;
    try {
      txns = await solaApprovedBetween(new Date(a.startedAt.getTime() - 60_000), new Date(Math.min(now.getTime(), a.startedAt.getTime() + 24 * 3600_000)), deps.fetcher);
    } catch {
      txns = null; // Sola could not be checked now: looked at again next time (or emailed once the window is over)
    }
    const t = txns?.find((x) => x.refNum === heard.ref);
    const num = a.orderId ? orderNumber(a.orderId) : "?";
    const link = a.orderId ? `\n\n${config.baseUrl()}/admin/orders/${a.orderId}` : "";
    if (t && t.amountCents === a.amountCents) {
      await finish("matched");
      matched++;
      continue;
    }
    if (t) {
      await mail(`Hup Up Attractions: phone payment amount does not match, order #${num}`, `A caller paying order #${num} by phone: Sola said approved and read reference number ${heard.ref}, and the order was marked paid $${(a.amountCents / 100).toFixed(2)}. Sola's report shows reference ${heard.ref} for $${(t.amountCents / 100).toFixed(2)}.\n\nNothing was voided or refunded. Please check it in Sola.${link}`);
      await finish("amount differs");
      emailed++;
      continue;
    }
    if (now.getTime() < v.due) continue; // still inside the window: looked at again
    const same = (txns ?? []).filter((x) => x.amountCents === a.amountCents && x.at.getTime() >= a.startedAt.getTime() - 60_000);
    await mail(
      `Hup Up Attractions: phone payment not found in Sola, order #${num}`,
      `A caller paying order #${num} ($${(a.amountCents / 100).toFixed(2)}) by phone: Sola said approved and read reference number ${heard.ref}, and the order was marked paid. ${txns === null ? "Sola's report could not be checked" : `Sola's report does not show reference ${heard.ref}`} after ${Math.round((v.due - a.startedAt.getTime()) / 60_000)} minutes.${same.length ? `\n\nSola shows ${same.length === 1 ? "this charge" : "these charges"} of the same amount: ${same.map((x) => `reference ${x.refNum}, card ending ${x.last4 ?? "?"}`).join("; ")} (the reference number may have been heard wrong).` : ""}\n\nNothing was voided or refunded. Please check it in Sola.${link}`,
    );
    await finish("not found");
    emailed++;
  }
  return { matched, emailed };
}
