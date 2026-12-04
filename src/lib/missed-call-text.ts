/*
 * P-D (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved with an A2P check): one text after a missed call (the
 * caller hung up before a menu choice, or called while the office was closed) with the website booking link and the
 * hours. Admin "phoneMissedCallText" (off); its words (msg_missed_call) are a draft.
 *
 * A2P check (docs/sms-compliance-policy.md, section 2 "Get consent before texting", and the registered A2P 10DLC
 * campaign's opt-in ways: the website box, the phone menu question, staff reading the disclosure): a caller who never
 * agreed to texts may NOT be texted. So this sends only to a number that already has order-text consent (and never
 * replied STOP); for every other number nothing is sent and the call log says why. Texting numbers without consent is
 * not built.
 * Also: at most one per number per day (Eastern), never on Shabbos or Yom Tov (held until it is out, STOP checked
 * again then), and only a number that can get texts (a US number).
 */
import { and, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { usPhone } from "@/lib/phone";

export type MissedReason = "hung_up_before_choice" | "after_hours";
export type MissedTextResult = { sent: boolean; held?: boolean; reason: string };

/** Why this call counts as missed for the text, or null (a menu choice was made, a booking, or a voicemail left). */
export function missedReason(data: { menuKeys?: string[]; closedAtStart?: boolean; leftMessage?: boolean } | null | undefined, booked: boolean, when: string): MissedReason | null {
  if (booked || data?.leftMessage) return null;
  const afterHours = data?.closedAtStart === true;
  const noChoice = !(data?.menuKeys?.length);
  if (afterHours && (when === "both" || when === "after_hours")) return "after_hours";
  if (noChoice && (when === "both" || when === "hangup")) return "hung_up_before_choice";
  return null;
}

/** Midnight today in New York, as a moment. */
function startOfEasternDay(now: Date) {
  const day = now.toLocaleString("sv-SE", { timeZone: "America/New_York" }).slice(0, 10);
  const noonUtc = Date.parse(`${day}T12:00:00Z`);
  const offsetH = Number(new Date(noonUtc).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false })) - 12;
  return new Date(Date.parse(`${day}T00:00:00Z`) - offsetH * 3600_000);
}

export async function sendMissedCallText(input: { callSid: string; from: string | null | undefined; data: Parameters<typeof missedReason>[0]; booked: boolean; now?: Date }): Promise<MissedTextResult> {
  const now = input.now ?? new Date();
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.phoneMissedCallText !== true) return { sent: false, reason: "off" };
  const why = missedReason(input.data, input.booked, String(s.phoneMissedCallTextWhen ?? "both"));
  if (!why) return { sent: false, reason: "not a missed call" };
  const { loadPromptOverrides, promptText, promptWaiting } = await import("@/lib/ivr/prompts");
  const prompts = await loadPromptOverrides();
  if (promptWaiting(prompts, "msg_missed_call")) return { sent: false, reason: "words waiting for Abraham" };
  const phone = usPhone(input.from);
  if (!phone) return { sent: false, reason: "no number that can get texts" };
  const { consentState, numberStopped } = await import("@/lib/sms-consent");
  if (await numberStopped(phone)) return { sent: false, reason: "replied STOP" };
  // A2P: only a number that already agreed to order texts
  if ((await consentState(phone)).transactional?.action !== "opt_in") return { sent: false, reason: "no order-text consent (A2P: never texted)" };
  const [today] = await db.select({ id: schema.messages.id }).from(schema.messages)
    .where(and(eq(schema.messages.event, "missed_call_text"), eq(schema.messages.contactPhone, phone), gte(schema.messages.createdAt, startOfEasternDay(now)))).limit(1);
  if (today) return { sent: false, reason: "already texted today" };
  const { customerServiceHours } = await import("@/lib/business-hours");
  const link = `${config.siteUrl()}/${String(s.phoneMissedCallTextLink ?? "book") === "home" ? "" : "book"}`.replace(/\/$/, "");
  const body = promptText(prompts, "msg_missed_call", { link, hours: customerServiceHours(s as never) });
  const { paymentTextHold, sendMessage } = await import("@/lib/sms");
  const hold = await paymentTextHold("afterShabbos", now); // Shabbos or Yom Tov: held until the hotline opens again
  const r = await sendMessage({ to: phone, body, kind: "transactional", event: "missed_call_text", callSid: input.callSid, ...(hold instanceof Date ? { holdUntil: hold } : {}) });
  return { sent: r.sent, held: hold instanceof Date || r.held, reason: r.sent ? why : (r.blocked ?? r.error ?? "not sent") };
}
