"use server";

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpsDisabledReason } from "@/app/text-alerts/actions";
import { catalogEmailedToday, catalogCardOn, claimCatalogSend, finishCatalogClaim, requestIp, validCatalogEmail } from "@/lib/catalog-request";

/** Website Phase W8 (Nov 30, 2026): the card's messages are Admin settings (starting as today's words). */
async function catalogWords() {
  const { getSettings } = await import("@/lib/settings");
  const { siteWordsFrom } = await import("@/lib/site-words");
  return siteWordsFrom(await getSettings()).catalog;
}

/** "Email me the catalog" on the website: the real catalog email (PDF attached), once per address per day. */
async function requestCatalogActionInner(_prev: { ok: boolean; message: string } | null, form: FormData): Promise<{ ok: boolean; message: string }> {
  if (!(await catalogCardOn())) return { ok: false, message: (await catalogWords()).failed };
  if (String(form.get("website") ?? "")) return { ok: true, message: (await catalogWords()).sent }; // a robot filled the hidden box
  // Deep check C3: the preview site shares the live database: nothing is sent or recorded from it
  const previewOff = await signUpsDisabledReason();
  if (previewOff) return { ok: false, message: previewOff };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!validCatalogEmail(email)) return { ok: false, message: (await catalogWords()).badEmail };
  if (await catalogEmailedToday(email)) return { ok: true, message: (await catalogWords()).again };
  // One internet address: at most 10 catalog sends a day (robots), with the usual "could not send" line
  // Deep check Nov 29 14:58 V1: the limit and the once-a-day check are claimed under a lock before sending
  const req = await requestIp();
  const claim = await claimCatalogSend({ kind: "email", entityId: email, ip: req.ip, userAgent: req.userAgent });
  if ("refused" in claim && claim.refused === "again") return { ok: true, message: (await catalogWords()).again };
  if ("refused" in claim) {
    await db.insert(schema.auditLog).values({ action: "catalog.website_limit", entityType: "email", entityId: email, ip: req.ip, after: { reason: "ip_daily_limit" } });
    return { ok: false, message: (await catalogWords()).failed };
  }
  const { sendCatalogEmail, recordCatalogRequest } = await import("@/lib/catalog-send");
  const r = await sendCatalogEmail(email).catch(() => ({ sent: false }));
  await finishCatalogClaim(claim.id, { sent: r.sent });
  await recordCatalogRequest({ callerPhone: null, channel: "email", to: email, sent: r.sent, source: "email" }).catch(() => null);
  return r.sent ? { ok: true, message: (await catalogWords()).sent } : { ok: false, message: (await catalogWords()).failed };
}

/**
 * "Text me the catalog" on the website (Abraham, Nov 18, 2026): the same catalog texts as key 8 and texting CATALOG
 * (the first text, then each photo), once per number per day, never after STOP; from the hotline number only.
 */
export type CatalogTextState = { ok: boolean; message: string; codeSent?: boolean; phone?: string } | null;

async function textCatalogActionInner(_prev: CatalogTextState, form: FormData): Promise<NonNullable<CatalogTextState>> {
  if (!(await catalogCardOn())) return { ok: false, message: (await catalogWords()).failed };
  // WB-36: how the number is proven (today = the ticked box); "email" turns the text form off
  const mode = await (await import("@/lib/catalog-text-mode")).catalogTextMode();
  if (mode === "email") return { ok: false, message: (await catalogWords()).failed };
  if (String(form.get("website") ?? "")) return { ok: true, message: (await catalogWords()).textSent };
  const { toE164 } = await import("@/lib/phone");
  const digits = String(form.get("phone") ?? "").replace(/\D/g, "");
  const phone = digits.length === 10 || (digits.length === 11 && digits.startsWith("1")) ? toE164(digits) : null;
  // Deep check Nov 30 03:00 Z31: a real North American number (area code and exchange never start with 0 or 1)
  if (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return { ok: false, message: (await catalogWords()).badPhone };
  // Plan A (Abraham, Nov 27, 2026, 1:52 AM): nothing is sent unless the consent box was ticked
  const { CATALOG_TEXT_DRAFT } = await import("@/lib/catalog-request-copy");
  const draftOk = process.env.VERCEL_ENV !== "production"; // unapproved lines show on preview only
  if (String(form.get("consent") ?? "") !== "yes") return { ok: false, message: draftOk ? CATALOG_TEXT_DRAFT.noConsent : (await catalogWords()).failed };
  // Deep check W-14: the website's daily text limit for the whole business (0 = none, as today)
  if (await (await import("@/lib/website-text-cap")).websiteTextCapReached()) return { ok: false, message: (await catalogWords()).failed };
  const { sendMessage } = await import("@/lib/sms");
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  // A number that replied STOP gets nothing (and no consent record: only START and YES lift a STOP)
  // Deep check 09:00 P11 (M27 completed): a STOP on ANY record with this number counts (duplicate records)
  const [stopped] = await db.select({ id: schema.customers.id }).from(schema.customers).where(and(eq(schema.customers.phone, phone), eq(schema.customers.smsOptOut, true))).limit(1);
  if (c?.smsOptOut || stopped) {
    // Deep check Nov 29 S39: the preview site shares the live database and writes nothing to it, this note included
    if (!(await signUpsDisabledReason())) await db.insert(schema.auditLog).values({ action: "catalog.website_text_request", entityType: "phone", entityId: phone, after: { replied: false, reason: "opted_out" } });
    return { ok: false, message: draftOk ? CATALOG_TEXT_DRAFT.stopped : (await catalogWords()).failed };
  }
  // Extra check E7 (Nov 27, 2026): a number that already got the catalog today gets the "already sent" line before any
  // new consent record is written (the send itself is also checked under a lock)
  const { catalogTextedToday } = await import("@/lib/catalog-send");
  if (await catalogTextedToday(phone)) return { ok: true, message: (await catalogWords()).textAgain };
  // Deep check C3: the preview site shares the live database: its draft lines above still show for review, but no
  // consent record is written and no text is sent from it
  const previewOff = await signUpsDisabledReason();
  if (previewOff) return { ok: false, message: previewOff };
  const req = await requestIp();
  // WB-36 code: a 6-digit code first (the sign-up code check and its limits); the right code sends the catalog
  if (mode === "code") {
    const { createSignUpCode, endSignUpCode, signupCodeSms } = await import("@/lib/signup-code");
    const { codeWordsNow, fillPhone } = await import("@/lib/signup-code-mode");
    const SIGNUP_CODE_WORDS = await codeWordsNow(); // WB-34: draft or own words
    const { CATALOG_CODE_PAGE } = await import("@/lib/catalog-text-mode");
    const made = await createSignUpCode({ phone, ip: req.ip, userAgent: req.userAgent, orders: false, promo: false, firstName: "", pageUrl: CATALOG_CODE_PAGE });
    if (made === "limit") return { ok: false, message: SIGNUP_CODE_WORDS.tooManyCodes };
    const sent = await sendMessage({ to: phone, body: signupCodeSms(made.code), kind: "system", event: "signup_code", log: false });
    if (!sent.sent && (sent.blocked || sent.error)) {
      await endSignUpCode(made.id);
      return { ok: false, message: SIGNUP_CODE_WORDS.notSent };
    }
    const shown = `(${phone.slice(2, 5)}) ${phone.slice(5, 8)}-${phone.slice(8)}`;
    return { ok: true, message: fillPhone(SIGNUP_CODE_WORDS.sentLine, shown), codeSent: true, phone: phone.slice(2) };
  }
  return sendCatalogNow(phone, c ?? null, req, mode === "reply" ? "reply" : "box");
}

/** The catalog texts (or, in reply mode, the one ask-to-reply text) after the number passed its check. */
async function sendCatalogNow(phone: string, c: { id: number } | null, req: Awaited<ReturnType<typeof requestIp>>, how: "box" | "code" | "reply"): Promise<NonNullable<CatalogTextState>> {
  const { CATALOG_TEXT_CONSENT, CATALOG_TEXT_CONSENT_VERSION } = await import("@/lib/catalog-request-copy");
  const { replyToCatalogText } = await import("@/lib/catalog-send");
  const { sendMessage } = await import("@/lib/sms");
  // One internet address: at most 10 catalog sends a day (robots), before any consent record or text
  // Deep check Nov 29 14:58 V1: claimed under a lock on the address (30 at once used to text 30 numbers)
  const claim = await claimCatalogSend({ kind: "text", entityId: phone, ip: req.ip, userAgent: req.userAgent });
  if ("refused" in claim) {
    await db.insert(schema.auditLog).values({ action: "catalog.website_limit", entityType: "phone", entityId: phone, ip: req.ip, after: { reason: "ip_daily_limit" } });
    return { ok: false, message: (await catalogWords()).failed };
  }
  // WB-36 reply: one short text asking for a CATALOG reply; the catalog goes when the reply comes (sms-inbound.ts)
  if (how === "reply") {
    const m = await import("@/lib/catalog-text-mode");
    const ask = await m.catalogReplyAskText();
    if (!ask) {
      await finishCatalogClaim(claim.id, { replied: false, reason: "no_words" });
      return { ok: false, message: (await catalogWords()).failed };
    }
    const sent = await sendMessage({ to: phone, body: ask, kind: "system", event: "catalog_reply_ask", customerId: c?.id });
    if (sent.sent) await m.recordCatalogReplyAsk(phone, req.ip);
    await finishCatalogClaim(claim.id, { replied: sent.sent, reason: "reply_ask" });
    const { getSettings } = await import("@/lib/settings");
    const asked = String(((await getSettings()) as Record<string, unknown>).siteCatalogReplyAskedLine ?? "").trim();
    return sent.sent ? { ok: true, message: asked || (process.env.VERCEL_ENV === "production" ? (await catalogWords()).textSent : m.CATALOG_REPLY_ASKED_DRAFT) } : { ok: false, message: (await catalogWords()).failed };
  }
  // The consent record: number, time, page, the exact box wording and the IP
  await db.insert(schema.smsConsents).values({
    customerId: c?.id ?? null,
    phone,
    scope: "catalog", // a one-time catalog text: not order texts, not promotions
    action: "opt_in",
    source: "web",
    method: "checkbox",
    wording: CATALOG_TEXT_CONSENT,
    wordingVersion: CATALOG_TEXT_CONSENT_VERSION,
    response: how === "code" ? "checked, verified by code" : "checked",
    ip: req.ip,
    userAgent: req.userAgent,
    pageUrl: req.referer,
  });
  const r = await replyToCatalogText(phone, {
    optedOut: false,
    send: (to, body, media) => sendMessage({ to, body, ...(media?.length ? { mediaUrls: media } : {}), kind: "system", event: "catalog_reply", customerId: c?.id }),
  }).catch(() => ({ replied: false, reason: "send_failed" as const }));
  await finishCatalogClaim(claim.id, r as unknown as Record<string, unknown>);
  if (r.replied) return { ok: true, message: (await catalogWords()).textSent };
  if (r.reason === "already_today") return { ok: true, message: (await catalogWords()).textAgain };
  return { ok: false, message: (await catalogWords()).failed };
}


/** WB-46: on a failure, the line chosen in Admin (default: as today). */
export async function requestCatalogAction(_prev: { ok: boolean; message: string } | null, form: FormData): Promise<{ ok: boolean; message: string }> {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => requestCatalogActionInner(_prev, form), (line): { ok: boolean; message: string } => ({ ok: false, message: line }));
}

/** WB-46: on a failure, the line chosen in Admin (default: as today). */
export async function textCatalogAction(_prev: CatalogTextState, form: FormData): Promise<NonNullable<CatalogTextState>> {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => textCatalogActionInner(_prev, form), (line): NonNullable<CatalogTextState> => ({ ok: false, message: line }));
}

/** WB-36 code: the code typed on the page; the right one (made for the catalog) sends the catalog texts. */
async function verifyCatalogCodeInner(_prev: CatalogTextState, form: FormData): Promise<NonNullable<CatalogTextState>> {
  if (!(await catalogCardOn())) return { ok: false, message: (await catalogWords()).failed };
  if (String(form.get("website") ?? "")) return { ok: true, message: (await catalogWords()).textSent };
  const { toE164 } = await import("@/lib/phone");
  const phone = toE164(String(form.get("phone") ?? "").replace(/\D/g, ""));
  const { checkSignUpCode } = await import("@/lib/signup-code");
  const SIGNUP_CODE_WORDS = await (await import("@/lib/signup-code-mode")).codeWordsNow(); // WB-34
  if (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return { ok: false, message: SIGNUP_CODE_WORDS.expired };
  const m = await import("@/lib/catalog-text-mode");
  if ((await m.catalogTextMode()) !== "code") return { ok: false, message: (await catalogWords()).failed };
  const previewOff = await signUpsDisabledReason();
  if (previewOff) return { ok: false, message: previewOff };
  const checked = await checkSignUpCode(phone, String(form.get("code") ?? ""));
  if (!checked.ok || checked.pending.pageUrl !== m.CATALOG_CODE_PAGE) {
    const reason = checked.ok ? "expired" : checked.reason;
    const msg = reason === "wrong" ? SIGNUP_CODE_WORDS.wrong : reason === "too_many_tries" ? SIGNUP_CODE_WORDS.tooManyTries : SIGNUP_CODE_WORDS.expired;
    return { ok: false, message: msg, codeSent: reason === "wrong", phone: phone.slice(2) };
  }
  // the number may have replied STOP or got the catalog while the code was open
  const [stopped] = await db.select({ id: schema.customers.id }).from(schema.customers).where(and(eq(schema.customers.phone, phone), eq(schema.customers.smsOptOut, true))).limit(1);
  if (stopped) return { ok: false, message: (await catalogWords()).failed };
  const { catalogTextedToday } = await import("@/lib/catalog-send");
  if (await catalogTextedToday(phone)) return { ok: true, message: (await catalogWords()).textAgain };
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  const req = await requestIp();
  return sendCatalogNow(phone, c ?? null, { ...req, ip: checked.ip ?? req.ip }, "code");
}

export async function verifyCatalogCodeAction(_prev: CatalogTextState, form: FormData): Promise<NonNullable<CatalogTextState>> {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => verifyCatalogCodeInner(_prev, form), (line): NonNullable<CatalogTextState> => ({ ok: false, message: line }));
}
