import { cutoffMinutesBeforeCandles } from "@/lib/closing-line";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { staffPause } from "@/lib/staff-pause";
import { bookingLock } from "@/lib/jewish-calendar";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import { getTwilio } from "@/lib/twilio-client";
import { inRecipientPromoHours, setPromoHours } from "@/lib/area-code-tz";
import { promoTextV2 } from "@/lib/promo-text";
import { PROMOS_PER_YEAR, PROMO_ENDING_V2, PROMO_OPENING, PROMO_PREFIX_V2 } from "@/lib/sms-consent-copy";
import { smsTermsV2Active } from "@/lib/sms-terms-v2";

export type MessageKind = "transactional" | "marketing" | "system";

export type SendInput = {
  to: string;
  body: string;
  mediaUrls?: string[];
  kind?: MessageKind;
  event?: string;
  customerId?: number | null;
  orderId?: number | null;
  callSid?: string | null;
  userId?: number | null;
  templateId?: number | null;
  /** false = don't store the body (sign-in codes). */
  log?: boolean;
  /** Test hook for the promotional quiet-hours check. */
  now?: Date;
  /** Internal (extra check J4): the plain-text resend of a picture text that failed; its words are already final. */
  mmsResend?: boolean;
  /** Payments PA-02: saved as held and sent by the held-texts run at this moment (STOP is checked again then). */
  holdUntil?: Date | null;
  /** Main proof 3 (textSecondNumberOn): this text is the copy to a customer's other phone (never copied again). */
  secondCopy?: boolean;
};

export type SendResult = {
  sent: boolean;
  messageId?: number;
  sid?: string;
  dev?: boolean;
  blocked?: "opted_out" | "no_marketing_consent" | "no_transactional_consent" | "not_allowed" | "card_number" | "quiet_hours" | "yearly_limit" | "not_active" | "test_only";
  /** A promotion outside quiet hours: saved and sent in the next window (after rechecking consent). */
  held?: boolean;
  error?: string;
  /** MMS failed and we fell back to plain SMS */
  mmsFallback?: boolean;
};

/** True if text contains something that looks like a payment card number (13-19 digits passing Luhn). */
export function containsCardNumber(text: string): boolean {
  const candidates = text.match(/(?:\d[ -]?){13,19}/g) || [];
  return candidates.some((c) => {
    const d = c.replace(/\D/g, "");
    if (d.length < 13 || d.length > 19) return false;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      let n = Number(d[d.length - 1 - i]);
      if (i % 2 === 1) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
    }
    return sum % 10 === 0;
  });
}

/**
 * Promotional texts go out only 8:00 AM - 9:00 PM in the recipient's local time: the time zone the customer
 * gave us, otherwise both the area-code zone(s) and New York time. See src/lib/area-code-tz.ts.
 */
export function inMarketingHours(to: string, now = new Date(), customerTimeZone?: string | null): boolean {
  // Abraham, Nov 27, 2026 (option B): promotional texts also wait out Shabbes and Yom Tov, and go out after
  return inRecipientPromoHours(to, now, customerTimeZone) && !restNow(now) && !promoCutoff(now);
}

/**
 * Deep check Nov 30, 2026 21:00 E10: promotions stop at the phone's own cut-off before candle lighting (Admin's
 * "phone cut-off" minutes, 15 by default), not at candle lighting itself. A held promo's whole-hour slot can fall
 * seconds before candle lighting (Fri Mar 26, 2027: 7:00:00 PM, candle lighting 7:00:10 PM) and Twilio sends its
 * queue at its own pace, so the last texts reached customers on Shabbos.
 */
function promoCutoff(now: Date): boolean {
  // the phone's own cut-off (closing line, Abraham, Dec 1, 2026), but never later than 15 minutes before candle
  // lighting: Twilio sends its queue at its own pace (E10), so promotions keep their margin before Shabbos
  const mins = Math.max(15, calendarCache?.s ? cutoffMinutesBeforeCandles(calendarCache.s as never) : 15);
  return smsBookingLock(new Date(now.getTime() + mins * 60_000)).locked;
}

async function stopLineEvery(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return ((await getSettings()) as unknown as Record<string, unknown>).stopFooterEvery === "every_text";
}

async function restTextHold(): Promise<string> {
  const { getSettings } = await import("@/lib/settings");
  return String(((await getSettings()) as unknown as Record<string, unknown>).restTextHold ?? "promos_only");
}

/** Shabbes or Yom Tov right now (from candle lighting until the hotline opens again after). */
export function restNow(now = new Date()): boolean {
  return smsBookingLock(now).locked;
}

/**
 * Extra check G8 (Nov 27, 2026): the Shabbes and Yom Tov holds for texts use Admin's calendar settings (candle
 * lighting minutes, reopen time, location), the same as the phone, not the built-in defaults. The settings are read
 * once a minute at most (sendMessage and the held-texts run refresh them); until the first read, the defaults.
 */
let calendarCache: { s: Parameters<typeof bookingLock>[1]; at: number } | null = null;
export async function refreshSmsCalendar(force = false) {
  if (!force && calendarCache && Date.now() - calendarCache.at < 60_000) return;
  try {
    const { getSettings } = await import("@/lib/settings");
    calendarCache = { s: (await getSettings()) as unknown as Parameters<typeof bookingLock>[1], at: Date.now() };
    // New plan item 36 (Dec 2, 2026): the Owner's promo sending hours, inside 8 AM - 9 PM only
    const h = calendarCache.s as unknown as { promoStartHour?: string; promoEndHour?: string };
    setPromoHours(h.promoStartHour, h.promoEndHour);
  } catch {
    // no database (some tests): the defaults
  }
}
function smsBookingLock(now: Date) {
  return calendarCache ? bookingLock(now, calendarCache.s) : bookingLock(now);
}
/** Q59: the staff pause (15 minutes before candle lighting until 10 minutes after havdalah), with Admin's calendar. */
function staffPauseCached(now: Date) {
  return calendarCache ? staffPause(now, calendarCache.s) : staffPause(now);
}

/**
 * Payments open question PA-02 (Dec 2, 2026): the payment-received text for a payment recorded during Shabbos or Yom
 * Tov (a phone sweep, a Sola notice or a Stripe event). mode "send" (the default, today): at once. "afterShabbos":
 * held until the hotline opens again. "nextMorning": held until 9:00 AM Eastern the next morning that is not Shabbos
 * or Yom Tov. "none": no text (the email and the paid page only). Returns null to send now, "none", or the moment.
 * The payment itself is always recorded at once; only the text waits.
 */
export async function paymentTextHold(mode: unknown, now = new Date()): Promise<Date | "none" | null> {
  const m = String(mode ?? "send");
  if (m !== "afterShabbos" && m !== "nextMorning" && m !== "none") return null;
  await refreshSmsCalendar();
  const lock = smsBookingLock(now);
  if (!lock.locked) return null;
  if (m === "none") return "none";
  const opens = lock.opensAt ? new Date(lock.opensAt) : null;
  if (!opens) return null;
  if (m === "afterShabbos") return opens;
  const { easternInput } = await import("@/lib/eastern-input");
  let day = opens.toLocaleString("sv-SE", { timeZone: "America/New_York" }).slice(0, 10);
  for (let i = 0; i < 6; i++) {
    const at = easternInput(`${day}T09:00`);
    if (at && at > opens && !smsBookingLock(at).locked) return at;
    day = new Date(Date.parse(`${day}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  }
  return opens;
}

/** Staff and Owner alert texts wait out Shabbes and Yom Tov (Abraham, Nov 27, 2026); sign-in codes never wait. */
export const STAFF_ALERTS_HELD = new Set(["owner_alert", "owner_forward", "compliance_alert", "info_email_alert"]);

/** Every promotional text begins with "Hup Up Attractions: Reply STOP to opt out." and then the offer. */
export function marketingBody(body: string, v2 = smsTermsV2Active()): string {
  if (v2) return marketingBodyV2(body);
  let offer = body.trim();
  if (offer.startsWith(PROMO_OPENING)) return offer;
  offer = offer.replace(/^hup up attractions\s*[:\-]\s*/i, "");
  offer = offer.replace(/\s*reply stop to opt out\.?\s*$/i, "");
  return `${PROMO_OPENING} ${offer}`.trim();
}

/** SMS Terms v2/v3: "Hup Up Attractions: <offer> Reply NOPROMO to stop promos, STOP to stop all texts." (shared with the Campaigns screen) */
export const marketingBodyV2 = promoTextV2;

/** Start of the current calendar year in New York. */
function nextYearStart(now = new Date()): Date {
  const y = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(now));
  return new Date(Date.UTC(y + 1, 0, 1, 5, 0, 0)); // Jan 1 00:00 New York (EST)
}

function yearStart(now = new Date()): Date {
  const y = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(now));
  // Jan 1 00:00 New York is 05:00 UTC (EST)
  return new Date(Date.UTC(y, 0, 1, 5, 0, 0));
}

/**
 * Promotional texts accepted for sending to this number this calendar year (Jan 1 - Dec 31, New York time), all
 * campaigns combined. A text counts once it is accepted (queued, held for the morning, sent, delivered, even if the
 * carrier later fails it); only texts we blocked or canceled before sending don't count, so retries never add more.
 */
/** The yearly promo limit (Admin setting promosPerYear, 5), read through the same connection as the send. */
async function yearlyLimit(exec: Pick<typeof db, "select"> = db): Promise<number> {
  const [r] = await exec.select({ v: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "promosPerYear")).limit(1);
  const n = Math.round(Number(r?.v ?? PROMOS_PER_YEAR));
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : PROMOS_PER_YEAR;
}

export async function promosThisYear(phone: string, now = new Date(), exec: Pick<typeof db, "select"> = db): Promise<number> {
  const [r] = await exec
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.contactPhone, phone),
        eq(schema.messages.kind, "marketing"),
        eq(schema.messages.direction, "out"),
        // Deep check Nov 30 03:00 Z20: a promotion counts in the year it goes out (a text held on Dec 31 and sent Jan 1
        // counts for the new year), not the year it was written
        sql`coalesce(${schema.messages.sendAfter}, ${schema.messages.createdAt}) >= ${yearStart(now)}`,
        // Deep check Nov 30 11:58 B31: and before next year starts (a text held from Dec 31 to Jan 1 counts for the new
        // year only, never in this year's count too)
        sql`coalesce(${schema.messages.sendAfter}, ${schema.messages.createdAt}) < ${nextYearStart(now)}`,
        // Extra check J4: a promotion that never reached the customer (failed, e.g. a picture text resent as plain text) doesn't count
        sql`${schema.messages.status} not in ('blocked', 'canceled', 'failed', 'undelivered')`,
      ),
    );
  return r?.n ?? 0;
}

/** Abraham (Nov 9, 2026): the first order text a customer gets, and the first after 30 days without one, ends with this. */
export const ORDER_STOP_LINE = "Reply STOP to opt out.";
export const ORDER_STOP_GAP_DAYS = 30;

/** True when this number hasn't been sent an order text (that went out) in the last 30 days, including never. */
export async function needsOrderStopLine(phone: string, now = new Date()): Promise<boolean> {
  // New plan item 35 (Dec 2, 2026): the gap is the Owner's (Messages and triggers > Text rules), 30 days to start
  const days = await (await import("@/lib/text-rules")).orderStopGapDays().catch(() => ORDER_STOP_GAP_DAYS);
  const since = new Date(now.getTime() - days * 86_400_000);
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.contactPhone, phone),
        eq(schema.messages.kind, "transactional"),
        eq(schema.messages.direction, "out"),
        gte(schema.messages.createdAt, since),
        sql`${schema.messages.status} not in ('blocked', 'failed', 'undelivered', 'canceled')`,
      ),
    );
  return (r?.n ?? 0) === 0;
}

/** Order text body: the STOP line only on the first text or after a 30-day gap; never twice. */
/** True when this number agreed to order texts and no order text went out since (the first text after consent). */
export async function needsConsentFooter(phone: string): Promise<boolean> {
  const [c] = await db
    .select({ at: schema.smsConsents.createdAt, action: schema.smsConsents.action })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "transactional")))
    .orderBy(desc(schema.smsConsents.createdAt), desc(schema.smsConsents.id))
    .limit(1);
  if (!c || c.action !== "opt_in") return false;
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.contactPhone, phone),
        eq(schema.messages.kind, "transactional"),
        eq(schema.messages.direction, "out"),
        gte(schema.messages.createdAt, c.at),
        sql`${schema.messages.status} not in ('blocked', 'failed', 'undelivered', 'canceled')`,
      ),
    );
  return (r?.n ?? 0) === 0;
}

/** "Msg frequency varies. Msg and data rates may apply. Reply STOP to opt out, HELP for help. Terms: {link}" (Admin-editable). */
export async function consentFooter(): Promise<string> {
  const { messageText } = await import("@/lib/ivr/prompts");
  return messageText("msg_first_text_footer", { link: `${config.siteUrl()}/sms-terms` });
}

/** Abraham, Nov 27, 2026 (item 5): the ending of the first text a number ever gets from us, word for word. */
export const FIRST_TEXT_STOP_HELP = " Reply STOP to stop, or HELP for help.";
/** Customer texts that get the first-text ending: order and payment texts, and the catalog and other texts a customer asked for. */
const FIRST_TEXT_SYSTEM_EVENTS = new Set(["catalog_request", "catalog_reply", "menu_key_request", "confirmation_resend", "join_invite"]);
function FIRST_TEXT_KINDS(kind: MessageKind, event: string | undefined): boolean {
  // Deep check Nov 30 03:00 Z11: the Owner's text auto-replies (event "auto_reply:<id>") are texts a customer asked for too
  return kind === "transactional" || (kind === "system" && (FIRST_TEXT_SYSTEM_EVENTS.has(event ?? "") || (event ?? "").split(":")[0] === "auto_reply"));
}
/** The text already tells how to stop and get help (the sign-up confirmation, for one). */
export const hasStopAndHelp = (body: string) => /\bSTOP\b/.test(body) && /\bHELP\b/.test(body);
export function withFirstTextLine(body: string, ending: string = FIRST_TEXT_STOP_HELP): string {
  return `${body.trimEnd()} ${ending.trim()}`;
}
/** WB-47: which ending a number's first text gets (Admin, Texts and promotions); today's by default. */
async function firstTextEndingMode(): Promise<"today" | "long" | "short"> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = String(((await getSettings()) as Record<string, unknown>).firstTextEndingMode ?? "today");
    return v === "long" || v === "short" ? v : "today";
  } catch {
    return "today";
  }
}
/** The ending as the Owner set it (Hotline prompts > Texts and emails, msg_first_text_stop_help), else the approved words. */
async function firstTextEnding(): Promise<string> {
  try {
    const { messageText } = await import("@/lib/ivr/prompts");
    return (await messageText("msg_first_text_stop_help")).trim() || FIRST_TEXT_STOP_HELP;
  } catch {
    return FIRST_TEXT_STOP_HELP;
  }
}
/**
 * True when no text from us has ever gone out to this number (blocked, failed and canceled ones do not count). Deep check
 * Nov 30 W-F2: a STOP / NOPROMO confirmation saved as "replied" (sent by Twilio as the webhook reply, f538e11) does not
 * count either, nor the "ignored" lines a text auto-reply leaves in the customer's texts when it does not answer (never
 * sent), so the number's first real text still ends with the STOP / HELP line (Abraham's Nov 27 rule).
 */
export async function neverTexted(phone: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .where(and(eq(schema.messages.contactPhone, phone), eq(schema.messages.direction, "out"), sql`${schema.messages.status} not in ('blocked', 'failed', 'undelivered', 'canceled', 'replied', 'ignored')`));
  return (r?.n ?? 0) === 0;
}

export function withOrderStopLine(body: string, needed: boolean): string {
  const b = body.trim();
  if (!needed || /\bSTOP\b/i.test(b)) return b;
  return `${b} ${ORDER_STOP_LINE}`;
}

async function customerByPhone(phone: string) {
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  return c ?? null;
}

/** Every text goes through the Twilio Messaging Service (Abraham, Nov 16, 2026); never straight from the number on
 * the live site. Off the live site (local tests) the number is used. */
/**
 * Decided item O1 alternative (Dec 2, 2026; costs money, Owner only, OFF): promotions from a second Twilio number.
 * Off (today): every customer text from the usual sender ((845) 415-7585 / the messaging service).
 */
async function promoSender(kind: string | null | undefined): Promise<{ from?: string; messagingServiceSid?: string }> {
  if (kind === "marketing") {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as unknown as Record<string, unknown>;
    const n = toE164(String(s.promoSecondNumber ?? ""));
    const { codeSwitch } = await import("@/lib/code-switches");
    if (codeSwitch("promo_second_number", false) && n) return { from: n };
  }
  return senderParams();
}

function senderParams(): { from?: string; messagingServiceSid?: string } {
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) return { messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID };
  return config.isProd() ? {} : { from: process.env.TWILIO_PHONE_NUMBER };
}

/** The texting test window (Abraham, Nov 16, 2026): until he opens it, only the test numbers get customer texts. */
export async function testWindowBlocks(to: string, event: string | undefined): Promise<boolean> {
  if (process.env.VERCEL_ENV !== "production" || STAFF_EVENTS.has(event ?? "")) return false;
  // A catalog the person asked for (key 8 or texting CATALOG) is not held by the test window (Abraham, Nov 18, 2026:
  // a catalog request from (845) 395-5264 was held and never reached Twilio)
  if (REQUESTED_EVENTS.has(event ?? "")) return false;
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  if (!s.smsTestOnly) return false;
  // OT-05 (deep check, Dec 2, 2026): the Owner's text auto-replies, while the test window is on: "test" (today, only the
  // test numbers get them) or "send" (they go out like a catalog the person asked for)
  if ((event ?? "").startsWith("auto_reply:") && (await (await import("@/lib/setting-scope")).settingHere("autoReplyTestWindow", { channel: "text" })) === "send") return false;
  const list = String(s.smsTestNumbers).split(/[\n,;]+/).map((x) => x.replace(/\D/g, "").slice(-10)).filter(Boolean);
  return !list.includes(to.replace(/\D/g, "").slice(-10));
}

/**
 * Automatic (non-customer-program) messages: each purpose must be listed here, so "system" can't be used to
 * get around consent. Only the two marked `afterStop` may reach a number that replied STOP.
 */
export const SYSTEM_EVENTS: Record<string, { afterStop: boolean }> = {
  login_code: { afterStop: false }, // staff sign-in codes
  switch_code: { afterStop: false }, // Owner safety-check codes before turning on a sensitive switch (Hark review item 9)
  owner_forward: { afterStop: false }, // copy of an incoming text to the owner
  owner_alert: { afterStop: false }, // "new paid order" to the owner
  info_email_alert: { afterStop: false }, // every info@ email, texted to the owner (Abraham, Nov 17, 2026)
  compliance_alert: { afterStop: false }, // compliance report to the owner
  consent_confirmation: { afterStop: false }, // confirmation right after a customer opts in
  signup_code: { afterStop: false }, // Nov 30, 2026: the 6-digit code a website text sign-up must type back (src/lib/signup-code.ts); never after STOP
  seasonal_join_confirm: { afterStop: false }, // Nov 27, 2026: the approved seasonal offers sign-up confirmation, once per number (src/lib/seasonal-confirm.ts)
  catalog_reply_ask: { afterStop: false }, // WB-36 reply way: one text asking to reply CATALOG (off by default)
  signup_yes_ask: { afterStop: false }, // decided item W18: the YES way asks once (off by default)
  keep_offers_ask: { afterStop: false }, // WB-54 ask: one keep-offers text the Owner sends (off by default)
  opt_out_confirmation: { afterStop: true }, // the single permitted confirmation of an opt-out
  reenroll_request: { afterStop: true }, // the START confirmation asking the customer to reply YES
  promo_confirm_request: { afterStop: false }, // SMS Terms v2: asks for a YES reply (written promotional consent)
  catalog_request: { afterStop: false }, // key 8: the caller asked for our catalog by text (one text, never a promo sign-up)
  item_photo: { afterStop: false }, // P-C (Dec 4, 2026; Admin "phoneTextPhotoTerms", off): the caller asked for this one picture text of an item
  terms_link: { afterStop: false }, // Terms step press 1 (Abraham, Dec 3, 2026): the caller asked for this one text with the Terms link
  terms_link_after_start: { afterStop: false }, // that Terms link, once, after the number texted START within 24 hours
  confirmation_resend: { afterStop: false }, // box 148, press 1: the payment confirmation to the number the caller entered
  catalog_reply: { afterStop: false }, // texting CATALOG: the reply with the catalog (Nov 18, 2026: was refused as an order text)
  join_invite: { afterStop: false }, // JOIN invitation: once per customer, separate text, only while JOIN_INVITE_ON (off until Abraham picks the wording)
  menu_key_request: { afterStop: false }, // a key set in Admin (Nov 26, 2026): the caller asked for this text with a key; never after STOP
  staff_shift_reminder: { afterStop: false }, // A47 (Dec 3, 2026): a worker's shift reminder (Off unless set in Admin)
  auto_reply: { afterStop: false }, // Nov 30, 2026: the Owner's text auto-reply to a keyword the customer texted ("auto_reply:<id>"); never after STOP
};

export type Customer = typeof schema.customers.$inferSelect;
type Blocked = NonNullable<SendResult["blocked"]>;

/** Latest order/service (transactional) consent decision for a number is an opt-in. */
export async function hasTransactionalConsent(phone: string): Promise<boolean> {
  const [row] = await db
    .select({ action: schema.smsConsents.action })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "transactional")))
    .orderBy(desc(schema.smsConsents.createdAt), desc(schema.smsConsents.id))
    .limit(1);
  return row?.action === "opt_in";
}

/**
 * Every rule a text must pass, checked at the moment of sending (also for held promotions):
 *  - system texts: listed purpose only; after STOP only the opt-out confirmation and the START confirmation;
 *  - STOP blocks both programs;
 *  - order/service texts need order/service consent;
 *  - promotional texts need promotional consent and the 8 AM - 9 PM window.
 */
/** Did any customer record with this phone number reply STOP? */
async function numberOptedOut(to: string, exec: Pick<typeof db, "select"> = db): Promise<boolean> {
  if (!to) return false;
  const rows = await exec.select({ phone: schema.customers.phone, optOut: schema.customers.smsOptOut }).from(schema.customers).where(and(eq(schema.customers.phone, to), eq(schema.customers.smsOptOut, true))).limit(1);
  return rows.some((r) => r.optOut === true && r.phone === to);
}

export async function checkEligibility(input: { to: string; kind: MessageKind; event?: string | null; customer: Customer | null; now?: Date; heldRecheck?: boolean; exec?: Pick<typeof db, "select"> }): Promise<Blocked | null> {
  const { to, kind, customer } = input;
  // Deep check Nov 27 (item 14): STOP counts for the number, whichever customer record it was saved on (two records
  // with the same phone could let a text through to a number that replied STOP)
  const stopped = async () => Boolean(customer?.smsOptOut) || (await numberOptedOut(to, input.exec));
  if (kind === "system") {
    const rule = input.event ? (SYSTEM_EVENTS[input.event] ?? SYSTEM_EVENTS[input.event.split(":")[0]]) : undefined;
    if (!rule) return "not_allowed";
    if (!rule.afterStop && (await stopped())) return "opted_out";
    return null;
  }
  if (await stopped()) return "opted_out";
  if (kind === "transactional") return (await hasTransactionalConsent(to)) ? null : "no_transactional_consent";
  if (!customer?.marketingOptIn) return "no_marketing_consent";
  // Abraham, Nov 30, 2026, 10:14 PM ET: a website promotions sign-up saved without the phone code gets no promotions
  // WB-54: also on the live site when the Owner chose exclude (unproven-signups.ts)
  if (await (await import("@/lib/unproven-signups")).unprovenBlocksPromo(to, input.exec)) return "no_marketing_consent";
  if (!input.heldRecheck && (await promosThisYear(to, input.now, input.exec)) >= (await yearlyLimit(input.exec))) return "yearly_limit";
  if (!inMarketingHours(to, input.now, customer.timeZone)) return "quiet_hours";
  return null;
}

/** Next time (on the hour, within 7 days) the promotional window is open for this recipient. */
export function nextPromoWindow(to: string, from: Date, customerTimeZone?: string | null): Date | null {
  const t = new Date(from);
  t.setUTCMinutes(0, 0, 0);
  for (let i = 1; i <= 24 * 7; i++) {
    const c = new Date(t.getTime() + i * 3600 * 1000);
    if (inMarketingHours(to, c, customerTimeZone)) return c;
  }
  return null;
}

/**
 * Main proof 3 (Dec 3, 2026; checklist A43; switch textSecondNumberOn, Off by default = today: one number per customer):
 * a transactional text (order, payment, reminder; never a promotion) that was sent to a customer also goes to the
 * other phones staff saved for that customer (Customers, Other Contacts, customerContactsOn). Each copy goes through
 * every check of its own number (consent, STOP, quiet hours, the preview guard), exactly like a text to that number.
 */
export async function secondNumbersFor(customerId: number | null | undefined, primary: string): Promise<string[]> {
  if (!customerId) return [];
  const { and, eq, isNull } = await import("drizzle-orm");
  const rows = await db.select({ v: schema.customerContacts.value }).from(schema.customerContacts).where(and(eq(schema.customerContacts.customerId, customerId), eq(schema.customerContacts.kind, "phone"), isNull(schema.customerContacts.removedAt)));
  return [...new Set(rows.map((r) => toE164(r.v)).filter((p): p is string => Boolean(p) && p !== primary))];
}

/**
 * The single way the app sends a text. Logs every message (content, type, who, links, status), applies every
 * consent rule, holds promotions that fall outside quiet hours for the next window, refuses card numbers, and
 * falls back from MMS to SMS if media fails.
 *
 * Consolidation review (Dec 3, 2026): the text itself is sent by sendOneMessage, which is the earlier sendMessage body
 * unchanged (its MMS retry calls itself, so a retry is never copied). With textSecondNumberOn Off (the default) this
 * wrapper sends nothing more and returns sendOneMessage's own result; the only extra step is reading the settings after
 * a sent order text with a customer, and a failure there can never change the result
 * (tests/sms-second-number-off.test.ts proves one send with the same arguments).
 */
export async function sendMessage(input: SendInput): Promise<SendResult> {
  const r = await sendOneMessage(input);
  if (!r.sent || input.secondCopy || (input.kind ?? "transactional") !== "transactional" || !input.customerId) return r;
  try {
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (st.textSecondNumberOn !== true || st.customerContactsOn !== true) return r;
    for (const n of await secondNumbersFor(input.customerId, toE164(input.to) ?? "")) await sendOneMessage({ ...input, to: n, secondCopy: true }).catch(() => null);
  } catch {
    // the first text was sent; a copy problem never changes its result
  }
  return r;
}

/** One text to one number: the earlier sendMessage body (exported for tests/sms-second-number-off.test.ts only). */
export async function sendOneMessage(input: SendInput): Promise<SendResult> {
  const to = toE164(input.to);
  if (!to) return { sent: false, error: "Invalid phone number" };
  // WF-4 (PREVIEW_WRITE_GUARD "on", off by default): the preview site sends no text and saves no message row
  {
    const g = await import("@/lib/preview-write-guard");
    if (g.previewRefuses(`text to ...${to.slice(-4)} (${input.event ?? input.kind ?? "transactional"})`)) return { sent: false, error: g.PREVIEW_SEND_REFUSED };
  }
  await refreshSmsCalendar();
  const kind = input.kind ?? "transactional";
  const log = input.log !== false;
  // Extra check J4: a plain-text resend after a failed picture text keeps the words already prepared (no second footer)
  if (kind === "marketing" && !input.mmsResend) input = { ...input, body: marketingBody(input.body) };
  // Abraham, Nov 27, 2026 (item 5): the FIRST text a number ever gets from us carries STOP and HELP (the website's grey
  // lines say only "Message and data rates may apply."). Catalog, order and payment link texts to a number that never
  // got a text from us end with exactly " Reply STOP to stop, or HELP for help."; later texts do not.
  // Decided item O10: only the first text (today); "every_text" (off by default) puts the line on every such text
  const first = !input.mmsResend && FIRST_TEXT_KINDS(kind, input.event) && !hasStopAndHelp(input.body) && ((await stopLineEvery()) || (await neverTexted(to)));
  // WB-47 (deep check website, Dec 2, 2026): today = the short ending for brand-new numbers and the long footer on the
  // first order text after consent; long = the long footer both times; short = the short ending both times
  const endMode = first || (kind === "transactional" && !input.mmsResend) ? await firstTextEndingMode() : "today";
  if (first) input = { ...input, body: endMode === "long" ? `${input.body.trim()} ${await consentFooter()}` : withFirstTextLine(input.body, await firstTextEnding()) };
  else if (kind === "transactional" && !input.mmsResend) {
    // The first text after a texting consent carries the full disclosure and the terms link (Abraham, Nov 24, 2026)
    const footer = (await needsConsentFooter(to)) ? (endMode === "short" ? (hasStopAndHelp(input.body) ? "" : (await firstTextEnding()).trim()) : await consentFooter()) : null;
    input = { ...input, body: footer ? `${input.body.trim()} ${footer}` : withOrderStopLine(input.body, await needsOrderStopLine(to, input.now)) };
  }

  if (containsCardNumber(input.body)) {
    return { sent: false, blocked: "card_number", error: "Message looks like it contains a card number and was not sent." };
  }
  input = { ...input, body: withSiteLinks(input.body), ...(input.mediaUrls?.length ? { mediaUrls: input.mediaUrls.map((u) => withSiteLinks(u)) } : {}) };
  // Never a test payment link (Hark's audit item 4, Nov 24, 2026): /paid?...&dev=1 skipped the card step
  if (containsTestPayLink(input.body)) {
    return { sent: false, blocked: "not_allowed", error: "Message contains a test payment link and was not sent." };
  }

  const customer = input.customerId
    ? (await db.select().from(schema.customers).where(eq(schema.customers.id, input.customerId)))[0] ?? null
    : await customerByPhone(to);

  // Texting is approved (A2P, Nov 15, 2026). On the live site every text goes through the Messaging Service, so none
  // goes out until its ID is in Vercel; then the test window holds customer texts to the test numbers only.
  const a2pOff = process.env.VERCEL_ENV === "production" && !process.env.TWILIO_MESSAGING_SERVICE_SID;
  const testOnly = !a2pOff && (await testWindowBlocks(to, input.event));

  // O40 (emergencyPauseSends, off = today): every text stops except sign-in and switch codes
  if (await (await import("@/lib/emergency-pause")).sendsPaused({ event: input.event }).catch(() => false)) {
    await db.insert(schema.auditLog).values({ action: "sms.paused", entityType: "order", entityId: input.orderId ? String(input.orderId) : null, after: { phoneLast4: to.slice(-4), event: input.event ?? null } }).catch(() => null);
    return { sent: false, error: (await import("@/lib/emergency-pause")).PAUSED_NOTE };
  }
  // CR-B151 / CR-B19 (pausesOn, pauseTexts; Off = today): one order, one customer or all texts paused
  {
    const why = await (await import("@/lib/automation-pause")).textPaused(input).catch(() => null);
    if (why) {
      await db.insert(schema.auditLog).values({ action: "sms.paused", entityType: "order", entityId: input.orderId ? String(input.orderId) : null, after: { phoneLast4: to.slice(-4), event: input.event ?? null, why } }).catch(() => null);
      return { sent: false, error: why };
    }
  }
  // O42 (duplicateGuardMinutes, 0 = off): the same words to this number a few minutes ago are not sent again
  if (!input.mmsResend) {
    const dup = await (await import("@/lib/duplicate-guard")).duplicateText(to, input.body, input.event, input.now, input.mediaUrls ?? []).catch(() => null);
    if (dup) {
      await db.insert(schema.auditLog).values({ action: "sms.duplicate_stopped", entityType: "order", entityId: input.orderId ? String(input.orderId) : null, after: { phoneLast4: to.slice(-4), event: input.event ?? null, firstAt: dup.toISOString() } }).catch(() => null);
      return { sent: false, error: (await import("@/lib/duplicate-guard")).DUPLICATE_NOTE };
    }
  }

  // Promotions: the count and the save happen under a lock on this number, so campaigns running at the same time can
  // never push a customer past the yearly limit.
  const decideAndSave = async (exec: typeof db) => {
    if (kind === "marketing" && typeof exec.execute === "function") await exec.execute(sql`select pg_advisory_xact_lock(hashtext(${"promo:" + to}))`);
    let blocked: Blocked | null = a2pOff ? "not_active" : testOnly ? "test_only" : await checkEligibility({ to, kind, event: input.event, customer, now: input.now, exec });
    // Staff and Owner alerts during Shabbes or Yom Tov: held, then sent right after (customer-requested texts never wait)
    // Decided item O7: customer-requested texts go right away (today); "all" (off by default) holds every text except
    // sign-in and switch codes until Shabbos or Yom Tov ends (promotions are held either way)
    const holdAll = kind !== "marketing" && !blocked && !["login_code", "switch_code"].includes(String(input.event)) && (await restTextHold()) === "all";
    const lock = !blocked && ((kind === "system" && STAFF_ALERTS_HELD.has(String(input.event))) || holdAll) ? smsBookingLock(input.now ?? new Date()) : null;
    if (lock?.locked) blocked = "quiet_hours";
    // Q59 (Abraham, Dec 1, 2026): a staff text typed in Admin during the Shabbos / Yom Tov pause (15 minutes before
    // candle lighting until 10 minutes after havdalah) is held and goes out by itself after the pause
    const pause = !blocked && input.event === "staff_reply" ? staffPauseCached(input.now ?? new Date()) : null;
    if (pause?.paused) blocked = "quiet_hours";
    // PA-02: a payment-received text held for after Shabbos or the next morning (Admin's choice)
    const holdUntil = !blocked && input.holdUntil && input.holdUntil.getTime() > (input.now ?? new Date()).getTime() ? input.holdUntil : null;
    if (holdUntil) blocked = "quiet_hours";
    const held = blocked === "quiet_hours";
    const sendAfter = !held ? null : holdUntil ? holdUntil : pause?.paused ? pause.until : lock?.locked ? lock.opensAt : nextPromoWindow(to, input.now ?? new Date(), customer?.timeZone);
    if (held && sendAfter) await (await import("@/lib/wake-flags")).armWake("held-texts", sendAfter, { earliest: true });
    let messageId: number | undefined;
    if (log || held || kind === "marketing") {
      const [row] = await exec
        .insert(schema.messages)
        .values({
          direction: "out",
          fromNumber: process.env.TWILIO_PHONE_NUMBER ?? null,
          toNumber: to,
          contactPhone: to,
          body: input.body,
          mediaUrls: input.mediaUrls ?? [],
          kind,
          event: input.event ?? null,
          status: held ? "held" : blocked ? "blocked" : "queued",
          errorMessage: blocked ? await blockReasonText(blocked, exec) : null,
          sendAfter,
          customerId: customer?.id ?? null,
          orderId: input.orderId ?? null,
          callSid: input.callSid ?? null,
          userId: input.userId ?? null,
          templateId: input.templateId ?? null,
        })
        .returning({ id: schema.messages.id });
      messageId = row.id;
    }
    return { blocked, held, messageId, sendAfter };
  };
  const { blocked, held, messageId, sendAfter } = kind === "marketing" && typeof db.transaction === "function" ? await db.transaction((tx) => decideAndSave(tx as unknown as typeof db)) : await decideAndSave(db);
  // Decided item O8 alternative (costs money, Owner only, off): a held text is handed to Twilio's own scheduling instead
  // of our free timer (today). Only with the messaging service and a time 15 minutes to 35 days ahead; otherwise as today.
  if (held && messageId && sendAfter && (await twilioScheduled(messageId, to, input.body, input.mediaUrls, sendAfter))) return { sent: false, blocked: blocked ?? undefined, held, messageId, error: "Scheduled at Twilio" };
  if (blocked) return { sent: false, blocked, held, messageId, error: await blockReasonText(blocked) };
  return deliver({ messageId, to, body: input.body, mediaUrls: input.mediaUrls, customer, logBody: log, kind, retry: () => sendOneMessage({ ...input, mediaUrls: [], mmsResend: true }) });
}

async function twilioScheduled(messageId: number, to: string, body: string, mediaUrls: string[] | undefined, sendAt: Date): Promise<boolean> {
  const { codeSwitch } = await import("@/lib/code-switches");
  if (!codeSwitch("twilio_scheduling", false) || !process.env.TWILIO_MESSAGING_SERVICE_SID) return false;
  const ahead = sendAt.getTime() - Date.now();
  if (ahead < 15 * 60_000 || ahead > 35 * 86_400_000) return false;
  // audit Dec 4: never hand Twilio a send time inside Shabbos or Yom Tov; our own held-texts job checks the calendar then
  if (restNow(sendAt)) return false;
  const client = getTwilio();
  if (!client) return false;
  try {
    const msg = await client.messages.create({ to, body, messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID, scheduleType: "fixed", sendAt, statusCallback: `${config.baseUrl()}/api/sms/status?m=${messageId}`, ...(mediaUrls?.length ? { mediaUrl: mediaUrls } : {}) } as never);
    await db.update(schema.messages).set({ status: "scheduled", twilioSid: msg.sid }).where(and(eq(schema.messages.id, messageId), eq(schema.messages.status, "held")));
    return true;
  } catch (e) {
    console.error("[sms] Twilio scheduling failed; the text stays held for our own timer", e);
    return false;
  }
}

async function deliver(m: { messageId?: number; to: string; body: string; mediaUrls?: string[]; customer: Customer | null; logBody: boolean; retry?: () => Promise<SendResult>; claimed?: boolean; kind?: string | null }): Promise<SendResult> {
  const { messageId, to } = m;
  const client = getTwilio();
  // O15: with "previewNoRealSends" on, a preview or development build logs the text instead of sending it
  const previewStop = await (await import("@/lib/preview-guard")).previewStopsSends();
  if (previewStop || !client || (!process.env.TWILIO_PHONE_NUMBER && !process.env.TWILIO_MESSAGING_SERVICE_SID)) {
    if (config.isProd() && !previewStop) {
      await markFailed(messageId, "config", "Twilio is not configured");
      return { sent: false, messageId, error: "Twilio is not configured" };
    }
    console.log(`[dev SMS to ${to}] ${m.logBody ? m.body : "(not logged)"}${m.mediaUrls?.length ? ` [media: ${m.mediaUrls.join(", ")}]` : ""}`);
    if (messageId) await db.update(schema.messages).set({ status: "dev" }).where(eq(schema.messages.id, messageId));
    return { sent: true, dev: true, messageId };
  }

  // Deep check 0600 M58: our message number rides on the status address, so Twilio's first status notice ties its
  // message id to our row even if this run is cut off right after Twilio accepted the text (it is then never re-held
  // and sent a second time)
  const statusCallback = `${config.baseUrl()}/api/sms/status${messageId ? `?m=${messageId}` : ""}`;
  const startedAt = new Date();
  try {
    // Deep check 06:00 M58: a held text (claimed "sending") is marked just before it is handed to Twilio, so a run cut
    // off after this point is never sent again (its result is unknown); one cut off before it is held again (G4)
    if (messageId) {
      const moved = await db.update(schema.messages).set({ status: "submitting" }).where(and(eq(schema.messages.id, messageId), eq(schema.messages.status, "sending"))).returning({ id: schema.messages.id });
      // Deep check W20a (Dec 1, 2026): a held text claimed by this run and canceled meanwhile (a STOP a few ms after the
      // claim, cancelPending) is never handed to Twilio
      if (m.claimed && !moved.length) return { sent: false, messageId, error: "Canceled before sending" };
    }
    const msg = await client.messages.create({ to, body: m.body, ...(await promoSender(m.kind)), statusCallback, ...(m.mediaUrls?.length ? { mediaUrl: m.mediaUrls } : {}) });
    // Deep check 11-28 N1: a status notice can reach us before this line (M58 saves its id); a status it already wrote
    // (sent, delivered, failed...) is never written back to "queued"
    if (messageId)
      await db
        .update(schema.messages)
        .set({ twilioSid: msg.sid, status: sql`CASE WHEN ${schema.messages.status} IS NULL OR ${schema.messages.status} IN ('submitting', 'sending', 'queued', 'accepted') THEN ${msg.status || "queued"} ELSE ${schema.messages.status} END` })
        .where(eq(schema.messages.id, messageId));
    return { sent: true, sid: msg.sid, messageId };
  } catch (e) {
    const err = e as { code?: number | string; message?: string };
    if (m.mediaUrls?.length && m.retry) {
      // Deep check 14:58 V32 (Nov 29, 2026): no answer from Twilio (a timeout or a dropped connection: no Twilio error
      // number) can still mean the picture text was taken, so Twilio is asked first; resending the words then made it
      // arrive twice. Taken = its id is kept, never resent; Twilio can't be asked = not resent (the row says so).
      const rejected = typeof (err as { status?: unknown }).status === "number" || /^\d+$/.test(String(err.code ?? ""));
      if (!rejected) {
        const found = await sentByTwilio(to, m.body, startedAt);
        if (found === "unknown") {
          await markFailed(messageId, "unclear", `Picture text: no answer from Twilio (${err.message ?? "no reply"}) and Twilio's log could not be checked, so it was not sent again (check Twilio's log).`);
          return { sent: false, messageId, error: "Picture text result unknown" };
        }
        if (found) {
          // Deep check Nov 30 W: the N1 rule here too: a status Twilio's notice already wrote (delivered...) is kept
          if (messageId)
            await db
              .update(schema.messages)
              .set({ twilioSid: found.sid, status: sql`CASE WHEN ${schema.messages.status} IS NULL OR ${schema.messages.status} IN ('submitting', 'sending', 'queued', 'accepted') THEN ${found.status || "sent"} ELSE ${schema.messages.status} END` })
              .where(eq(schema.messages.id, messageId));
          return { sent: true, sid: found.sid, messageId };
        }
      }
      // MMS failed: keep the record of the failure, then send the same text without media.
      await markFailed(messageId, err.code, `MMS failed: ${err.message}`);
      // Deep check Nov 30 06:00 A26: a picture-only text (catalog pictures have no words) has nothing to resend as plain
      // words; Twilio refuses an empty text (21602) and the daily report showed a second, false failure
      if (!String(m.body ?? "").trim()) return { sent: false, messageId, error: `MMS failed: ${err.message}` };
      const retry = await m.retry();
      return { ...retry, mmsFallback: true };
    }
    // Deep check Nov 30 06:00 A10: no answer from Twilio (a timeout, a dropped connection: no Twilio error number) can
    // still mean the text was taken. Twilio is asked, as for a picture text (V32); taken = its id and status are kept.
    // Otherwise the failure is written as a guess, so Twilio's own later status (sent, delivered) replaces it (N2): it
    // was "failed" for good, so the catalog could be texted twice a day and a 6th promotion could go out.
    const noAnswer = !(typeof (err as { status?: unknown }).status === "number" || /^\d+$/.test(String(err.code ?? "")));
    if (noAnswer) {
      const found = await sentByTwilio(to, m.body, startedAt);
      if (found && found !== "unknown") {
        if (messageId)
          await db
            .update(schema.messages)
            .set({ twilioSid: found.sid, status: sql`CASE WHEN ${schema.messages.status} IS NULL OR ${schema.messages.status} IN ('submitting', 'sending', 'queued', 'accepted') THEN ${found.status || "sent"} ELSE ${schema.messages.status} END` })
            .where(eq(schema.messages.id, messageId));
        return { sent: true, sid: found.sid, messageId };
      }
      await markFailed(messageId, undefined, `${CUT_OFF_GUESS}: no answer from Twilio (${err.message ?? "no reply"}); if Twilio took it, its status replaces this.`);
      return { sent: false, messageId, error: err.message || "SMS failed" };
    }
    await markFailed(messageId, err.code, err.message);
    if (String(err.code) === "21610" && m.customer) {
      // Twilio says the recipient unsubscribed: mirror it, like a STOP (extra check J3): every record with the number,
      // an opt-out record for each program, and nothing still waiting goes out
      // Deep check 06:00 M13: the number the text went to (an order's own text number can differ from the customer's
      // phone), never the customer's phone, which did not reply STOP
      const phone = toE164(m.to) ?? m.to;
      // Other bug 2 (Dec 1, 2026; V3): after STOP then JOIN, Twilio still blocks the number (JOIN is not yet an opt-in
      // keyword in the Twilio Console), so this 21610 is the old STOP: the JOIN sign-up is kept, and it is logged loudly
      const { joinAfterStopBlockedByTwilio } = await import("@/lib/catalog-join");
      if (phone && (await joinAfterStopBlockedByTwilio(phone).catch(() => false))) {
        console.error(`[21610] Twilio still blocks ${phone.slice(0, -4).replace(/\d/g, "*")}${phone.slice(-4)} after STOP then JOIN: add JOIN under Opt-in keywords in the Twilio Console (Messaging > Services > Opt-Out Management). The JOIN sign-up is kept.`);
        await db.insert(schema.auditLog).values({ action: "sms.join_blocked_by_twilio", entityType: "customer", entityId: String(m.customer.id), after: { phoneLast4: phone.slice(-4), messageId: messageId ?? null } }).catch(() => null);
        return { sent: false, messageId, error: err.message || "SMS failed" };
      }
      await db.update(schema.customers).set({ smsOptOut: true, marketingOptIn: false }).where(eq(schema.customers.phone, phone));
      if (phone) {
        for (const scope of ["transactional", "marketing"])
          await db.insert(schema.smsConsents).values({ customerId: m.customer.id, phone, scope, action: "opt_out", source: "carrier", method: "carrier", wording: "Twilio error 21610: the number replied STOP to the carrier" });
        await cancelQueuedMessages(phone).catch((e) => console.error("[21610] cancel waiting texts failed", e));
      }
    }
    return { sent: false, messageId, error: err.message || "SMS failed" };
  }
}

/**
 * Send promotions that were held for quiet hours and are now due. Each one is rechecked right before sending:
 * if the customer opted out or lost consent it is canceled (never sent); if it is still outside the window it is
 * moved to the next window.
 */
/** A held text is taken by one run only (Deep check Nov 27, item 17): held -> sending, or false when another run has it. */
async function claimHeld(id: number): Promise<boolean> {
  // send_after becomes the moment it was claimed, so a claim left by a run that was cut off can be told apart (G4)
  const [claimed] = await db.update(schema.messages).set({ status: "sending", sendAfter: new Date() }).where(and(eq(schema.messages.id, id), eq(schema.messages.status, "held"))).returning({ id: schema.messages.id });
  return Boolean(claimed);
}

/** Held texts sent per run (Extra check G4): a big campaign goes out over a few runs, within the time limit. */
export const HELD_TEXTS_PER_RUN = 200;
/** A held text claimed ("sending") this long ago whose run was cut off goes back to "held" (Extra check G4). */
export const STUCK_SENDING_MS = 15 * 60_000;
/** The start of the note our own sweep writes on a text cut off while being handed to Twilio (deep check 11-28 N2). */
export const CUT_OFF_GUESS = "Cut off while being handed to Twilio";

/** A text Twilio already has (deep check 06:00 M58): same number and words, sent since `since`; "unknown" when Twilio
 *  can't be asked. */
async function sentByTwilio(to: string, body: string, since: Date): Promise<{ sid: string; status: string | null } | null | "unknown"> {
  const client = getTwilio();
  if (!client || !to) return null; // no Twilio here: nothing could have gone out through it
  try {
    // Deep check Nov 29 14:58 V47: Twilio fills in "date sent" only once a message has gone out; a picture text still
    // queued when our side timed out (picture texts often take seconds) was not found by that filter and was sent a second
    // time. The newest texts to the number are read, and matched by when Twilio created them.
    // Deep check Nov 30 (V47 follow-up): the newest 50 alone miss a text that went out when 50 newer texts came after it
    // (the Owner's phone gets many alerts), so the texts SENT since the claim are read too (Twilio's "sent after" filter)
    const from = since.getTime() - 60_000;
    const [newest, sentSince] = await Promise.all([client.messages.list({ to, limit: 50 }), client.messages.list({ to, dateSentAfter: new Date(from), limit: 200 })]);
    const hit = [...newest, ...sentSince].find((x) => (x.body ?? "").trim() === body.trim() && (!x.dateCreated || new Date(x.dateCreated).getTime() >= from));
    return hit ? { sid: hit.sid, status: hit.status ?? null } : null;
  } catch {
    return "unknown";
  }
}

/**
 * Deep check 03:00 T29 (Nov 29, 2026): a held picture text whose picture Twilio refuses goes out as the same words without
 * the picture, as a text sent straight away does (the held run had no fallback, so the customer got nothing). The plain
 * copy is its own message row (the failed picture try stays on record).
 */
function plainRetry(m: typeof schema.messages.$inferSelect, to: string, customer: Customer | null) {
  return async (): Promise<SendResult> => {
    const [row] = await db
      .insert(schema.messages)
      .values({ direction: "out", fromNumber: m.fromNumber, toNumber: m.toNumber, contactPhone: m.contactPhone, body: m.body, mediaUrls: [], kind: m.kind, event: m.event, status: "queued", customerId: m.customerId, orderId: m.orderId, callSid: m.callSid, userId: m.userId, templateId: m.templateId })
      .returning({ id: schema.messages.id });
    return deliver({ messageId: row.id, to, body: m.body, mediaUrls: [], customer, logBody: true });
  };
}

/**
 * The texts the held sender handles: promotions and system texts, and the held staff replies and payment-received texts
 * (review fix, Dec 3, 2026: the cut-off recovery now covers the same texts, so a held payment text whose run was cut off
 * is never stuck in "sending" or "submitting").
 */
const heldKinds = () => or(inArray(schema.messages.kind, ["marketing", "system"]), inArray(schema.messages.event, ["staff_reply", "payment_confirmation"]));

export async function processHeldPromotions(now = new Date()): Promise<{ sent: number; canceled: number; rescheduled: number }> {
  // O40 audit (Dec 3, 2026): while the emergency pause is on, held texts stay held (nothing is sent, canceled or moved)
  if (await (await import("@/lib/emergency-pause")).sendsPaused({}).catch(() => false)) return { sent: 0, canceled: 0, rescheduled: 0 };
  await refreshSmsCalendar(true);
  // Deep check 06:00 M58: cut off while being handed to Twilio: Twilio may have sent it, so it is never sent again
  await db
    .update(schema.messages)
    .set({ status: "failed", errorMessage: `${CUT_OFF_GUESS}: the result is unknown, so it was not sent again (check Twilio's log).` })
    .where(
      and(
        eq(schema.messages.status, "submitting"),
        isNull(schema.messages.twilioSid),
        heldKinds(),
        lte(schema.messages.sendAfter, new Date(now.getTime() - STUCK_SENDING_MS)),
      ),
    );
  // Extra check G4 (Nov 27, 2026): a held text claimed by a run that was cut off (time limit) is "sending" with no
  // Twilio id; 15 minutes after it was claimed it is held again, so it goes out instead of waiting forever
  const stuck = await db
    .select()
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.status, "sending"),
        isNull(schema.messages.twilioSid),
        heldKinds(),
        lte(schema.messages.sendAfter, new Date(now.getTime() - STUCK_SENDING_MS)),
      ),
    );
  for (const m of stuck) {
    // Deep check 06:00 M58 (Nov 27, 2026): the run may have been cut off right after Twilio took the text (before its
    // id was saved). Twilio is asked first: a text with the same words to the same number since the claim is that one
    // (its id and status are saved, never sent again); Twilio can't be checked = it waits for the next run
    const found = await sentByTwilio(m.toNumber || m.contactPhone || "", m.body, m.sendAfter ?? now);
    if (found === "unknown") continue;
    if (found) await db.update(schema.messages).set({ twilioSid: found.sid, status: found.status || "sent" }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending")));
    else await db.update(schema.messages).set({ status: "held" }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending")));
  }
  const due = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.status, "held"), heldKinds(), lte(schema.messages.sendAfter, now)))
    .orderBy(asc(schema.messages.sendAfter), asc(schema.messages.id)) // oldest first
    .limit(HELD_TEXTS_PER_RUN);
  const out = { sent: 0, canceled: 0, rescheduled: 0 };
  // Deep check Nov 30 17:58 D2: a run of up to 200 texts takes time: the Shabbos / Yom Tov lock and the 8 AM - 9 PM
  // window are judged at each text's own moment (the run's time plus the real time gone by), never at the run's start
  const startedReal = Date.now();
  const runStart = now;
  for (const m of due) {
    now = new Date(runStart.getTime() + (Date.now() - startedReal));
    const to = m.toNumber || m.contactPhone || "";
    const customer = m.customerId ? ((await db.select().from(schema.customers).where(eq(schema.customers.id, m.customerId)))[0] ?? null) : await customerByPhone(to);
    if (m.event === "staff_reply") {
      // Q59: a staff text held for the Shabbos / Yom Tov pause
      const pause = staffPauseCached(now);
      if (pause.paused) {
        await db.update(schema.messages).set({ sendAfter: pause.until }).where(eq(schema.messages.id, m.id));
        out.rescheduled++;
      } else if ((await claimHeld(m.id)) && (await deliver({ messageId: m.id, to, body: m.body, mediaUrls: m.mediaUrls ?? [], customer, logBody: true, kind: m.kind, retry: plainRetry(m, to, customer) })).sent) out.sent++;
      continue;
    }
    if (m.event === "payment_confirmation") {
      // PA-02: a payment-received text held over Shabbos or Yom Tov; never on Shabbos, and a STOP since then cancels it
      const lock = smsBookingLock(now);
      if (lock.locked) {
        await db.update(schema.messages).set({ sendAfter: lock.opensAt }).where(eq(schema.messages.id, m.id));
        out.rescheduled++;
        continue;
      }
      const blocked = await checkEligibility({ to, kind: "transactional", event: m.event, customer, now });
      if (blocked) {
        await db.update(schema.messages).set({ status: "canceled", errorMessage: `Canceled before sending: ${await blockReasonText(blocked)}` }).where(eq(schema.messages.id, m.id));
        out.canceled++;
      } else if ((await claimHeld(m.id)) && (await deliver({ messageId: m.id, to, body: m.body, mediaUrls: m.mediaUrls ?? [], customer, logBody: true, retry: plainRetry(m, to, customer) })).sent) out.sent++;
      continue;
    }
    if (m.kind === "system") {
      // a staff alert held for Shabbes or Yom Tov
      const lock = smsBookingLock(now);
      if (lock.locked) {
        await db.update(schema.messages).set({ sendAfter: lock.opensAt }).where(eq(schema.messages.id, m.id));
        out.rescheduled++;
      } else if ((await claimHeld(m.id)) && (await deliver({ messageId: m.id, to, body: m.body, mediaUrls: m.mediaUrls ?? [], customer, logBody: true, kind: m.kind, retry: plainRetry(m, to, customer) })).sent) out.sent++;
      continue;
    }
    let blocked = await checkEligibility({ to, kind: "marketing", customer, now, heldRecheck: true });
    // The yearly limit again, at sending (Abraham, Nov 27, 2026): this held text already counts, so the others must be under it
    if (!blocked && (await promosThisYear(to, now)) - 1 >= (await yearlyLimit())) blocked = "yearly_limit";
    if (blocked === "quiet_hours") {
      await db.update(schema.messages).set({ sendAfter: nextPromoWindow(to, now, customer?.timeZone) }).where(eq(schema.messages.id, m.id));
      out.rescheduled++;
    } else if (blocked) {
      await db.update(schema.messages).set({ status: "canceled", errorMessage: `Canceled before sending: ${await blockReasonText(blocked)}` }).where(eq(schema.messages.id, m.id));
      out.canceled++;
    } else {
      // Deep check Nov 27 (item 17): claimed first, so two runs at the same moment never send the same text twice
      if (!(await claimHeld(m.id))) continue;
      // Deep check W20a (Dec 1, 2026): a STOP that landed just after the eligibility check above (milliseconds) cancels
      // it: the number's STOP is read again after the claim (cancelPending also cancels a claimed text, see deliver)
      const fresh = m.customerId ? ((await db.select().from(schema.customers).where(eq(schema.customers.id, m.customerId)))[0] ?? null) : await customerByPhone(to);
      if ((await checkEligibility({ to, kind: "marketing", customer: fresh, now, heldRecheck: true })) === "opted_out") {
        await db.update(schema.messages).set({ status: "canceled", errorMessage: OPTED_OUT_CANCEL }).where(and(eq(schema.messages.id, m.id), eq(schema.messages.status, "sending")));
        out.canceled++;
        continue;
      }
      const r = await deliver({ messageId: m.id, to, body: m.body, mediaUrls: m.mediaUrls ?? [], customer, logBody: true, kind: m.kind, retry: plainRetry(m, to, customer), claimed: true });
      if (r.sent) out.sent++;
    }
  }
  // the free timer: when the next held text is due (or nothing waiting)
  const wake = await import("@/lib/wake-flags");
  const nextHeld = async () => (await db.select({ at: schema.messages.sendAfter }).from(schema.messages).where(eq(schema.messages.status, "held")).orderBy(asc(schema.messages.sendAfter)).limit(1))[0]?.at ?? null;
  let next = await nextHeld();
  // Deep check Nov 29 U19 (= 03:00 T27): a new-device alert held over Shabbes / Yom Tov uses the same timer; with only
  // that alert waiting, this run deleted the timer and the alert waited for the 3-hourly run after Shabbes ended
  if ((await db.select({ id: schema.signIns.id }).from(schema.signIns).where(eq(schema.signIns.alertPending, true)).limit(1)).length) {
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const { getSettings } = await import("@/lib/settings");
    const opensAt = bookingLock(now, (await getSettings()) as never).opensAt ?? null;
    if (opensAt && (!next || opensAt.getTime() < next.getTime())) next = opensAt;
  }
  // Deep check Nov 30 11:58 B7: emails held over Shabbos / Yom Tov (an invoice sent then, V28; the "paid after the
  // cut-off" email) wait in inbox_drafts.send_at on the same timer; a run with no held text deleted it and they went out
  // up to 3 hours late. The earliest one counts too (one already due while Shabbos lasts: the reopen time).
  const d = schema.inboxDrafts;
  const draftAt = (await db.select({ at: d.sendAt }).from(d).where(and(isNull(d.discardedAt), isNull(d.sentReplyId), sql`${d.sendAt} IS NOT NULL`)).orderBy(asc(d.sendAt)).limit(1))[0]?.at ?? null;
  if (draftAt) {
    let at: Date | null = draftAt;
    if (draftAt.getTime() <= now.getTime()) {
      const { bookingLock } = await import("@/lib/jewish-calendar");
      const { getSettings } = await import("@/lib/settings");
      const lock = bookingLock(now, (await getSettings()) as never);
      at = lock.locked ? (lock.opensAt ?? null) : null; // not locked: the inbox job in this same run sends it
    }
    if (at && (!next || at.getTime() < next.getTime())) next = at;
  }
  await wake.armWake("held-texts", next);
  // Extra check G10 (Nov 27, 2026): a text held while this run was finishing could be overwritten by a later time;
  // read again after writing and move the timer earlier if needed (never later)
  const again = await nextHeld();
  if (again && (!next || again.getTime() < next.getTime())) await wake.armWake("held-texts", again, { earliest: true });
  return out;
}

const OPTED_OUT_CANCEL = "Canceled: customer opted out before it was sent";

/** Message statuses that mean "not sent yet" (held by us, or scheduled/queued at Twilio). */
const PENDING_STATUSES = ["held", "scheduled", "queued", "accepted"];

/**
 * Opt-out: cancel every promotional text for this number that hasn't gone out yet. Held texts (ours) are
 * canceled outright; texts already handed to Twilio are canceled through the API (and marked canceled only if
 * Twilio confirms). Every send also rechecks consent at the moment of sending.
 */
export async function cancelQueuedPromotions(phone: string): Promise<number> {
  return cancelPending(phone, ["marketing"]);
}

/** SMS v3 STOP: cancel every outgoing text to this number that hasn't gone out yet (order texts and promos). */
export async function cancelQueuedMessages(phone: string): Promise<number> {
  return cancelPending(phone, ["marketing", "transactional", "system"]);
}

async function cancelPending(phone: string, kinds: string[]): Promise<number> {
  const pending = await db
    .select({ id: schema.messages.id, sid: schema.messages.twilioSid, status: schema.messages.status })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.contactPhone, phone),
        inArray(schema.messages.kind, kinds),
        eq(schema.messages.direction, "out"),
        // W20a: a held text a run has just claimed ("sending", not yet with Twilio) is canceled too
        or(inArray(schema.messages.status, PENDING_STATUSES), and(eq(schema.messages.status, "sending"), isNull(schema.messages.twilioSid))),
      ),
    );
  const client = getTwilio();
  let canceled = 0;
  for (const m of pending) {
    if (m.sid) {
      if (!client) continue;
      try {
        await (client.messages as unknown as (sid: string) => { update: (p: { status: string }) => Promise<unknown> })(m.sid).update({ status: "canceled" });
      } catch (e) {
        console.error("Could not cancel promotion at Twilio (it may already be sending)", m.sid, e);
        continue;
      }
    }
    // a claimed text already handed on ("submitting": Twilio may have it) is left as it is
    await db
      .update(schema.messages)
      .set({ status: "canceled", errorMessage: OPTED_OUT_CANCEL })
      .where(and(eq(schema.messages.id, m.id), inArray(schema.messages.status, [...PENDING_STATUSES, "sending"])));
    canceled++;
  }
  return canceled;
}

/** A test link (dev=1) in a message: never sent, anywhere (Abraham, Nov 25, 2026: one reached a customer). */
export function containsTestPayLink(body: string, _env: Record<string, string | undefined> = process.env): boolean {
  return /[?&]dev=1\b/.test(body);
}

/**
 * Every customer link uses the real site address (Abraham, Nov 25, 2026): on the live site a vercel.app address in a
 * text is replaced by https://hupupattractions.com (the same pages answer there).
 */
export function withSiteLinks(body: string, env: Record<string, string | undefined> = process.env): string {
  if (env.VERCEL_ENV !== "production") return body;
  const site = (env.PUBLIC_SITE_URL || "https://hupupattractions.com").replace(/\/$/, "");
  return body.replace(/https?:\/\/[a-z0-9-]+\.vercel\.app/gi, site);
}

/**
 * One check for every customer text and email (item 7, Abraham Nov 25, 2026): vercel.app addresses become the real site
 * on the live site, and a message holding a test link (dev=1) is never sent.
 */
export function customerSafe(body: string, env: Record<string, string | undefined> = process.env): { body: string; blocked: boolean } {
  const out = withSiteLinks(body, env);
  return { body: out, blocked: containsTestPayLink(out, env) };
}

export const NO_TEXT_CONSENT = "No text consent; call or email.";
/** SMS v3: the exact note on every texting screen until Twilio approves texting. */
export const TEXTING_NOT_ACTIVE = "Not active yet: waiting for Twilio A2P approval";
/** Texts to our own staff (not customers): allowed before A2P approval. */
const STAFF_EVENTS = new Set(["owner_alert", "owner_forward", "compliance_alert", "login_code", "switch_code", "info_email_alert"]);
const REQUESTED_EVENTS = new Set(["catalog_request", "catalog_reply", "menu_key_request", "seasonal_join_confirm"]); // + a text the caller asked for with a key set in Admin (Nov 26, 2026)

const BLOCK_REASON: Record<Blocked, string> = {
  opted_out: "Customer replied STOP. They must text START to receive texts again.",
  no_marketing_consent: "Customer has not opted in to promotional texts.",
  no_transactional_consent: NO_TEXT_CONSENT,
  not_allowed: "This kind of automatic message is not allowed.",
  card_number: "Message looks like it contains a card number and was not sent.",
  quiet_hours: "Held: promotional texts are sent only between 8 AM and 9 PM in the customer's local time.",
  yearly_limit: `Not sent: this customer already got ${PROMOS_PER_YEAR} promotional texts this year (the most allowed).`,
  not_active: TEXTING_NOT_ACTIVE,
  test_only: "Not sent: texting is in its test window, so only the test numbers get texts until Abraham opens it to everyone.",
};

/** Deep check Nov 29 14:58 V32: the yearly-limit note names the Owner's own limit (Admin), not always 5. */
async function blockReasonText(b: keyof typeof BLOCK_REASON, exec: Pick<typeof db, "select"> = db): Promise<string> {
  if (b !== "yearly_limit") return BLOCK_REASON[b];
  return `Not sent: this customer already got ${await yearlyLimit(exec)} promotional texts this year (the most allowed).`;
}

async function markFailed(messageId: number | undefined, code: unknown, message: string | undefined) {
  if (!messageId) return;
  await db
    .update(schema.messages)
    .set({ status: "failed", errorCode: code === undefined ? null : String(code), errorMessage: message ?? null })
    .where(eq(schema.messages.id, messageId));
}

/**
 * Decided item A44 (Off): the Owner's Send Now for a staff text held for the Shabbos / Yom Tov pause (staffSendNowOn,
 * All Settings, Texts and emails). Only a held staff text (event staff_reply); claimed first, so the scheduler can't
 * send it twice. Owner only and logged, checked by the caller. Held texts otherwise go out exactly as before.
 */
export async function sendHeldStaffTextNow(messageId: number): Promise<boolean> {
  const [m] = await db.select().from(schema.messages).where(and(eq(schema.messages.id, messageId), eq(schema.messages.status, "held"), eq(schema.messages.event, "staff_reply"))).limit(1);
  if (!m) return false;
  const to = m.toNumber || m.contactPhone || "";
  const customer = m.customerId ? ((await db.select().from(schema.customers).where(eq(schema.customers.id, m.customerId)))[0] ?? null) : await customerByPhone(to);
  if (!(await claimHeld(m.id))) return false;
  return (await deliver({ messageId: m.id, to, body: m.body, mediaUrls: m.mediaUrls ?? [], customer, logBody: true, kind: m.kind, retry: plainRetry(m, to, customer) })).sent;
}
