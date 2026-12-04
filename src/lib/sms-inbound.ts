import { and, eq, gte, isNull, like, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { formatPhone, toE164 } from "@/lib/phone";
import { LIVE_PUBLIC_EMAIL, NEW_EMAIL_LIVE, NEW_PUBLIC_EMAIL } from "@/lib/config";
import { getSettings } from "@/lib/settings";
import { checkHelpText, extraKeywords, type ExtraKeywords } from "@/lib/text-rules";
import { emailIncomingText } from "@/lib/owner-alerts";
import { CUT_OFF_GUESS, cancelQueuedMessages, cancelQueuedPromotions, sendMessage } from "@/lib/sms";
import { TRANSACTIONAL_CONFIRMATION_SMS } from "@/lib/sms-consent";
import { promoConfirmRequestSms, smsTermsV2Active } from "@/lib/sms-terms-v2";
import { cancelPendingReenroll, handleStart, handleYes, requestPromoConfirmation } from "@/lib/sms-reenroll";

export const STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"];
export const START_WORDS = ["START", "UNSTOP"];
/** YES only counts as a reply to an active START confirmation (see sms-reenroll.ts). */
export const YES_WORDS = ["YES"];
export const HELP_WORDS = ["HELP", "INFO"];
export const NOPROMO_WORDS = ["NOPROMO"];
/** SMS Terms v2 (Abraham, Nov 9, 2026): JOIN asks for (or confirms) the promotional program. */
export const JOIN_WORDS = ["JOIN"];

export type Keyword = "stop" | "start" | "yes" | "help" | "nopromo" | "join" | null;

/** Unambiguous opt-out words that also count anywhere in a short message ("unsubscribe me", "opt me out"). */
const OPT_OUT_IN_PHRASE = ["STOPALL", "UNSUBSCRIBE", "OPTOUT", "REVOKE"];
/**
 * A clear request to stop all texts (Abraham, Nov 16, 2026): Stop texting me, Stop messaging me, Don't text me,
 * No more texts, Take me off your list, Remove my number, Unsubscribe me, Leave me alone, Wrong number.
 */
const FULL_STOP_REQUESTS = [
  /\bSTOP (?:TEXTING|MESSAGING|CONTACTING) (?:ME|THIS NUMBER|MY NUMBER|US)\b/,
  /\b(?:DONT|DO NOT) (?:TEXT|MESSAGE|CONTACT) (?:ME|THIS NUMBER|MY NUMBER|US)\b/,
  /\bNO MORE (?:TEXTS?|MESSAGES?)\b/,
  /\b(?:TAKE|REMOVE) ME (?:OFF|FROM) (?:YOUR |THE |THIS )?LIST\b/,
  /\bREMOVE (?:MY|THIS) NUMBER\b/,
  /\bLEAVE ME ALONE\b/,
  /\bWRONG NUMBER\b/,
  /\b(?:DONT|DO NOT) WANT (?:ANY )?(?:MORE )?(?:TEXTS|MESSAGES|THESE)\b/,
];
const WRONG_NUMBER = /^(?:(?:SORRY|HI|HELLO|PLEASE)\s+)*(?:THIS IS (?:THE |A )?)?WRONG (?:NUMBER|NUMBR|NUM|PERSON)\b/;

/**
 * Exact keyword match (the whole message is the keyword, ignoring case, spaces and punctuation), or an
 * opt-out word inside a short message. `exact` is false for the phrase case: Twilio's carrier-level opt-out
 * only reacts to exact keywords, so the app must block and confirm those itself.
 */
export function detectKeywordDetail(body: string, v2 = smsTermsV2Active(), extra?: ExtraKeywords, stopInSentence: "promo" | "all" = "promo"): { keyword: Keyword; exact: boolean } {
  const w = body.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (STOP_WORDS.includes(w)) return { keyword: "stop", exact: true };
  // SMS Terms v2 (section 7): a reply of WRONG NUMBER removes the number, like STOP. Twilio doesn't treat it as a
  // carrier keyword, so the app blocks it and sends the one opt-out confirmation itself.
  if (v2 && WRONG_NUMBER.test(body.trim().toUpperCase().replace(/[^A-Z\s]/g, " ").replace(/\s+/g, " ").trim())) return { keyword: "stop", exact: false };
  if (START_WORDS.includes(w)) return { keyword: "start", exact: true };
  if (YES_WORDS.includes(w)) return { keyword: "yes", exact: true };
  if (HELP_WORDS.includes(w)) return { keyword: "help", exact: true };
  if (NOPROMO_WORDS.includes(w)) return { keyword: "nopromo", exact: true };
  if (v2 && JOIN_WORDS.includes(w)) return { keyword: "join", exact: true };
  // New plan item 35 (Dec 2, 2026): the Owner's extra words (Messages and triggers > Text rules). Twilio does not know
  // them, so they are never "exact": the app blocks and confirms a STOP word, and answers a HELP word, itself.
  if (extra?.stop.includes(w)) return { keyword: "stop", exact: false };
  if (extra?.help.includes(w)) return { keyword: "help", exact: false };
  if (extra?.nopromo.includes(w)) return { keyword: "nopromo", exact: false };
  const words = body.toUpperCase().replace(/\bOPT[\s-]+(?:ME[\s-]+)?OUT\b/g, "OPTOUT").replace(/[^A-Z\s]/g, " ").split(/\s+/).filter(Boolean);
  const joined = words.join(" ").replace(/\bDON T\b/g, "DONT");
  // Abraham, Nov 16, 2026: only a clear request to stop all texts stops everything...
  if (words.some((x) => OPT_OUT_IN_PHRASE.includes(x)) || FULL_STOP_REQUESTS.some((r) => r.test(joined))) return { keyword: "stop", exact: false };
  // ...any other sentence with STOP in it stops promotional texts only (order texts keep coming). Deep check Dec 2 item
  // 29: Admin "stopInSentence" = "all" treats it as a full STOP (the 2025 rule on revoking consent "by any reasonable
  // means" is a question for Abraham and his lawyer); "promo" (default) is today's
  if (words.includes("STOP")) return { keyword: stopInSentence === "all" ? "stop" : "nopromo", exact: false };
  return { keyword: null, exact: false };
}

export function detectKeyword(body: string): Keyword {
  return detectKeywordDetail(body).keyword;
}

/** The default HELP reply; a custom text is used only if it still names the business and both contacts. */
/** HELP uses the same email as the SMS Terms and Privacy Policy on the live site: info@ once NEW_EMAIL_LIVE, gmail until then. */
export const HELP_EMAIL = NEW_EMAIL_LIVE ? NEW_PUBLIC_EMAIL : LIVE_PUBLIC_EMAIL;
export const HELP_REPLY = `Hup Up Attractions: For help, call (845) 777-7585 or email ${HELP_EMAIL}. Msg & data rates may apply. Reply STOP to opt out.`;

export function helpReply(custom?: string | null, contact?: { phoneDisplay: string; email: string } | null): string {
  const t = (custom ?? "").trim();
  // audit (Dec 2, 2026): the same full check as the save (name, phone, email, STOP, one text, plain words)
  if (t && !checkHelpText(t, HELP_EMAIL)) return t;
  // Deep check W-13 (Dec 2, 2026): with Admin "helpReplyUsesSiteContact" On, the same sentence with the phone and email
  // from Website > Business details (Off = today's fixed reply, the one in the texting registration)
  if (contact?.phoneDisplay && contact.email) return HELP_REPLY.replace("(845) 777-7585", contact.phoneDisplay).replace(HELP_EMAIL, contact.email);
  return HELP_REPLY;
}

/** W-13: the website's phone and email for the HELP reply, only while the switch is on (else null = today's reply). */
export async function helpContact(settings: Record<string, unknown>): Promise<{ phoneDisplay: string; email: string } | null> {
  const on = settings.helpReplyUsesSiteContact === true || settings.helpReplyUsesSiteContact === "true" || settings.helpReplyUsesSiteContact === "on";
  if (!on) return null;
  try {
    return await (await import("@/lib/site-content")).websiteContact();
  } catch {
    return null;
  }
}

/** Reply to NOPROMO (only when the number has not replied STOP). */
export const NOPROMO_CONFIRMATION =
  "Hup Up Attractions: You won't receive promotional texts anymore. You'll still get texts about your orders. Reply STOP to stop all texts.";

/** The single non-promotional confirmation allowed after an opt-out (sent when an opt-out was recognized in a phrase; Twilio confirms exact keywords itself). */
export const OPT_OUT_CONFIRMATION = "Hup Up Attractions: You're unsubscribed and won't receive more texts from us. Reply START to resubscribe.";

export type InboundResult = { messageId: number; keyword: Keyword; reply: string | null; forwarded: boolean };

/** Handle a Twilio inbound SMS/MMS webhook body (already signature-verified). */
export async function handleInboundSms(body: Record<string, string>): Promise<InboundResult> {
  const from = toE164(body.From) || body.From || "unknown";
  const text = body.Body ?? "";
  const numMedia = Number(body.NumMedia || 0);
  const mediaUrls = Array.from({ length: numMedia }, (_, i) => body[`MediaUrl${i}`]).filter(Boolean);

  // Duplicate webhook delivery: return the existing row. Extra check J2: an opt-out (STOP or NOPROMO) whose first
  // handling failed after the text was saved (no opt-out recorded since) is finished now, so Twilio's retry never loses it.
  let resume: { id: number; at: Date } | null = null;
  if (body.MessageSid) {
    const [dupe] = await db.select().from(schema.messages).where(eq(schema.messages.twilioSid, body.MessageSid));
    if (dupe) {
      const optOut = dupe.event === "keyword_stop" || dupe.event === "keyword_nopromo";
      // Deep check Nov 29 U27: a JOIN, START or YES whose first handling failed after the text was saved (no consent
      // record and no confirmation request since) is finished now too; each of them does nothing when run twice
      const optIn = dupe.event === "keyword_join" || dupe.event === "keyword_start" || dupe.event === "keyword_yes";
      const [done] = optOut
        ? await db
            .select({ id: schema.smsConsents.id })
            .from(schema.smsConsents)
            .where(and(eq(schema.smsConsents.phone, from), eq(schema.smsConsents.action, "opt_out"), gte(schema.smsConsents.createdAt, dupe.createdAt)))
            .limit(1)
        : optIn
          ? [
              ...(await db.select({ id: schema.smsConsents.id }).from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, from), gte(schema.smsConsents.createdAt, dupe.createdAt))).limit(1)),
              ...(await db.select({ id: schema.smsReenrollRequests.id }).from(schema.smsReenrollRequests).where(and(eq(schema.smsReenrollRequests.phone, from), gte(schema.smsReenrollRequests.requestedAt, dupe.createdAt))).limit(1)),
            ]
          : [{ id: 0 }];
      if (done) return { messageId: dupe.id, keyword: null, reply: null, forwarded: false };
      resume = { id: dupe.id, at: dupe.createdAt };
    }
  }

  // Match (or create) the customer by phone.
  let [customer] = await db.select().from(schema.customers).where(eq(schema.customers.phone, from)).limit(1);
  // A43 (Off): a text from a customer's saved extra phone is filed under that customer, not a new one
  if (!customer && from.startsWith("+")) {
    const sp = await import("@/lib/second-phone");
    if (sp.secondPhoneTextsOn((await getSettings()) as unknown as Record<string, unknown>)) {
      const id = await sp.customerBySecondPhone(from);
      if (id) [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, id)).limit(1);
    }
  }
  if (!customer && from.startsWith("+")) {
    [customer] = await db.insert(schema.customers).values({ phone: from, name: null }).returning();
  }

  const { keyword, exact } = detectKeywordDetail(text, undefined, await extraKeywords(), (await getSettings()).stopInSentence === "all" ? "all" : "promo");
  const [row] = resume ? [resume] : await db
    .insert(schema.messages)
    .values({
      direction: "in",
      fromNumber: from,
      toNumber: body.To ?? null,
      contactPhone: from,
      body: text,
      mediaUrls,
      kind: "inbound",
      event: keyword ? `keyword_${keyword}` : null,
      twilioSid: body.MessageSid ?? null,
      status: "received",
      customerId: customer?.id ?? null,
    })
    .returning({ id: schema.messages.id });

  // Pictures and files the customer sent (Abraham, Nov 16, 2026): our own copy in R2, saved with this message, the
  // customer and their booking. A file that can't be fetched never stops the text from being handled.
  if (numMedia > 0 && !resume) {
    const media = Array.from({ length: numMedia }, (_, i) => ({ url: body[`MediaUrl${i}`], contentType: body[`MediaContentType${i}`] })).filter((m) => m.url);
    const { saveIncomingMedia } = await import("@/lib/message-files");
    await saveIncomingMedia({ messageId: row.id, from, customerId: customer?.id ?? null, media }).catch((e) => console.error("[incoming text file] failed:", (e as Error).message));
  }

  // "MORE 123" from the Owner's cell: the full info@ email by text (Abraham, Nov 18, 2026)
  const { handleMoreRequest } = await import("@/lib/inbox");
  if (await handleMoreRequest(from, text).catch((e) => (console.error("[MORE] failed:", (e as Error).message), false))) {
    return { messageId: row.id, keyword: null, reply: null, forwarded: false };
  }

  // The Owner's text auto-replies (Abraham, Nov 30, 2026, 12:33 / 12:34 / 12:38 AM ET): a keyword he set in Admin gets
  // its reply, once inside its window (a repeat is ignored and logged); a chain step without its previous word is
  // treated as an unknown text. Carrier words (STOP, HELP, START, UNSTOP, JOIN) never get here: answered as always.
  if (!keyword && !resume && text.trim()) {
    const { handleAutoReply } = await import("@/lib/sms-auto-replies");
    await handleAutoReply({ from, text, customerId: customer?.id ?? null, inboundId: row.id }).catch((e) => console.error("[text auto-reply] failed:", (e as Error).message));
  }

  const settings = await getSettings();
  // read before the locked transaction (a second database call inside it would wait on the lock)
  const helpByApp = (await (await import("@/lib/setting-scope")).settingHere("helpReplyByApp", { channel: "text" })) === true;
  const helpTo = await helpContact(settings as Record<string, unknown>); // W-13 (null = today's reply)
  let reply: string | null = null;

  // Consent changes run in one transaction that locks this customer's row, so a STOP and a START/YES arriving at
  // the same time are applied one after the other and a YES can never restore consent after a STOP.
  const effects = { cancelAll: false, cancelPromos: false, sendStartConfirmation: false, sendReenrolled: false, sendPromoEnrolled: false, sendPromoConfirm: false, sendCatalogJoined: false, restored: false };
  if (customer && keyword) {
    await db.transaction(async (tx) => {
      // Extra check J1/J3: the number counts, not one record. Every record with this phone is locked (always in id
      // order, so two texts at once never lock in different orders), a STOP on any of them counts for START and YES,
      // and promotions count as on only while some record still has them on.
      const all = await tx.select().from(schema.customers).where(eq(schema.customers.phone, from)).orderBy(schema.customers.id).for("update");
      const [row] = all.some((x) => x.id === customer.id) ? all.filter((x) => x.id === customer.id) : await tx.select().from(schema.customers).where(eq(schema.customers.id, customer.id)).for("update");
      const c = { ...row, smsOptOut: all.some((x) => x.smsOptOut) || row.smsOptOut, marketingOptIn: all.some((x) => x.marketingOptIn) || row.marketingOptIn };
      const consent = (scope: string, action: string) =>
        tx.insert(schema.smsConsents).values({ customerId: c.id, phone: from, scope, action, source: "keyword", method: "keyword", keyword: text.trim().toUpperCase(), wording: text });
      if (keyword === "stop") {
        // STOP blocks both programs until the customer re-enrolls in each one.
        await tx.update(schema.customers).set({ smsOptOut: true, marketingOptIn: false }).where(eq(schema.customers.phone, from)); // every record (J1)
        await consent("transactional", "opt_out");
        await consent("marketing", "opt_out");
        await cancelPendingReenroll(tx, from); // a pending START confirmation dies; a late YES does nothing
        effects.cancelPromos = true;
        effects.cancelAll = smsTermsV2Active(); // SMS v3: STOP cancels every queued and scheduled message
        // Deep check 14:58 V32: a STOP phrase from a number already under STOP gets no second confirmation
        if (!exact && !c.smsOptOut) reply = OPT_OUT_CONFIRMATION;
      } else if (keyword === "start") {
        // Decision U26 (Abraham, Nov 30, 2026, 12:30 AM ET, final): START signs the number up right away, order texts and
        // promotions both, no YES step (as JOIN); the confirmation only the first time the number ever signs up
        // Decided item O4 alternative (off by default): "yes_confirm" = START asks YES first (the Nov 29 way)
        if ((settings as unknown as Record<string, unknown>).startJoinMode === "yes_confirm") {
          const { handleStart } = await import("@/lib/sms-reenroll");
          await handleStart(tx, c, from, text);
        } else {
          const { startKeyword } = await import("@/lib/sms-reenroll");
          const r = await startKeyword(tx, c, from, text);
          effects.sendCatalogJoined = r.joined;
          effects.restored = r.restored;
        }
      } else if (keyword === "yes") {
        // YES restores order/service consent only as a reply to an active START confirmation; otherwise nothing.
        // SMS Terms v2: YES also confirms a pending promotional confirmation text (written promotional consent).
        const r = await handleYes(tx, c, from, text);
        if (r.confirmed && r.scope === "marketing") effects.sendPromoEnrolled = true;
        else {
          effects.sendReenrolled = r.confirmed;
          effects.restored = r.confirmed;
          // Abraham, Nov 29, 2026, 12:13 AM: START then YES restored order texts; now the YES question for promotions
          if (r.confirmed && !c.marketingOptIn) effects.sendPromoConfirm = (await requestPromoConfirmation(tx, { ...c, smsOptOut: false }, from, `texted START, then "${text.trim()}"`)).sendConfirmation;
        }
      } else if (keyword === "join") {
        // Abraham, Nov 29, 2026, 12:13 AM: JOIN signs up for promotions right away, no YES step (also after a STOP)
        // Decided item O4 alternative (off by default): "yes_confirm" = JOIN asks YES first (the promo confirmation text)
        if ((settings as unknown as Record<string, unknown>).startJoinMode === "yes_confirm") {
          if (!c.marketingOptIn || c.smsOptOut) effects.sendPromoConfirm = (await requestPromoConfirmation(tx, c, from, `texted "${text.trim().slice(0, 60)}"`)).sendConfirmation;
        } else {
          const { catalogJoin } = await import("@/lib/catalog-join");
          effects.sendCatalogJoined = (await catalogJoin(tx, c, from, text)).sendConfirmation;
        }
      } else if (keyword === "nopromo") {
        // Internal keyword: promotions only. It never clears or weakens a STOP (smsOptOut stays as it is).
        await tx.update(schema.customers).set({ marketingOptIn: false }).where(eq(schema.customers.phone, from)); // every record (J1)
        await consent("marketing", "opt_out");
        effects.cancelPromos = true;
        if (!c.smsOptOut) reply = NOPROMO_CONFIRMATION;
      } else if (keyword === "help") {
        // Always answered (SMS Terms): identifies Hup Up Attractions and gives the support phone and email.
        // Twilio Advanced Opt-Out answers HELP with the approved text (Abraham, Nov 16, 2026): one reply only.
        // New plan item 35: one of the Owner's extra HELP words (not exact) is answered by the app (Twilio does not know it)
        // O-10: Twilio has no API for its HELP words; with helpReplyByApp on (off by default) the app answers exact HELP too
        reply = exact && !helpByApp ? null : helpReply(settings.helpReplyText, helpTo);
      }
    });
  }
  // Deep check 14:58 V32: the confirmation we send as the reply is kept with the customer's texts like every other text
  if (reply)
    try {
      await db
        .insert(schema.messages)
        .values({ direction: "out", fromNumber: body.To ?? process.env.TWILIO_PHONE_NUMBER ?? null, toNumber: from, contactPhone: from, body: reply, mediaUrls: [], kind: "system", event: keyword === "nopromo" ? "nopromo_confirmation" : keyword === "help" ? "help_reply" : "opt_out_confirmation", status: "replied", customerId: customer?.id ?? null });
    } catch (e) {
      console.error("[sms reply log] failed:", (e as Error).message); // the reply still goes out
    }
  // O-09: CANCEL from a number with an upcoming booking: the Owner's alert (off by default); the opt-out stays as it is
  // audit Dec 4 (Other): also when no customer has this number, an order texted to it (its text number) still counts
  if (keyword === "stop" && !resume)
    await import("@/lib/cancel-text-alert").then((m) => m.cancelTextAlert(from, text, customer?.id ?? null)).catch((e) => console.error("[cancel alert] failed:", (e as Error).message));
  // Immediately after the opt-out is saved: no promotion that was queued, held or scheduled may still go out.
  if (effects.cancelAll) await cancelQueuedMessages(from);
  else if (effects.cancelPromos) await cancelQueuedPromotions(from);
  // START: Twilio Advanced Opt-Out sends the approved "reply YES to confirm" text (Abraham, Nov 16, 2026), so the app
  // sends nothing; the waiting confirmation is still recorded, and YES re-enrolls as before.
  if (effects.sendReenrolled && customer)
    await sendMessage({ to: from, body: TRANSACTIONAL_CONFIRMATION_SMS, kind: "system", event: "consent_confirmation", customerId: customer.id });
  if (effects.sendPromoConfirm && customer) {
    const sent = await sendMessage({ to: from, body: promoConfirmRequestSms(), kind: "system", event: "promo_confirm_request", customerId: customer.id });
    // Main's finding (Dec 3, 2026): a YES text that was not sent does not leave the request waiting 24 hours
    if ((sent as { sent?: boolean } | undefined)?.sent === false) await (await import("@/lib/sms-reenroll")).promoConfirmNotSent(from, customer.id, (sent as { error?: string }).error, `texted "${text.trim().slice(0, 40)}"`);
  }
  // Terms step press 1 (Abraham, Dec 3, 2026): a Terms link asked for on a call within 24 hours while this number was
  // stopped goes out now that START (or START then YES) restored its texts, once
  if (effects.restored) await (await import("@/lib/terms-link")).sendTermsLinkAfterStart(from).catch((e) => console.error("[terms link after START]", (e as Error).message));
  // Abraham, Nov 27, 2026: the approved seasonal offers sign-up confirmation, once per number, also on Shabbes. A JOIN
  // reply to the catalog text, and a YES that confirms the website sign-up box (or a JOIN / staff request), both join.
  if ((effects.sendCatalogJoined || effects.sendPromoEnrolled) && customer) {
    const { sendSeasonalJoinConfirm } = await import("@/lib/seasonal-confirm");
    await sendSeasonalJoinConfirm(from, { customerId: customer.id });
  }

  // Decided item W18 (off by default): a YES within 24 hours of the website's YES-way text finishes that sign-up
  if (keyword === "yes" && !customer?.smsOptOut) await (await import("@/lib/signup-yes")).takeSignupYes(from).catch((e) => console.error("[signup yes]", (e as Error).message));
  // WB-54 ask (off by default): a YES within 7 days of our keep-offers text proves a website sign-up
  if (keyword === "yes" && !customer?.smsOptOut) await (await import("@/lib/unproven-signups")).takeKeepOffersYes(from, customer?.id ?? null).catch((e) => console.error("[keep offers]", (e as Error).message));
  // Texting CATALOG no longer sends the catalog (Abraham, Nov 24, 2026): it is a normal message in the staff inbox.
  // WB-36 reply (off by default): a CATALOG reply within a day of the website's ask-to-reply text sends the catalog once
  if (!keyword && /^\s*catalog\s*[.!]?\s*$/i.test(text) && !customer?.smsOptOut) {
    const { takeCatalogReply } = await import("@/lib/catalog-text-mode");
    if (await takeCatalogReply(from)) {
      const { CATALOG_TEXT_CONSENT_VERSION } = await import("@/lib/catalog-request-copy");
      await db.insert(schema.smsConsents).values({ customerId: customer?.id ?? null, phone: from, scope: "catalog", action: "opt_in", source: "sms", method: "reply", wording: "Replied CATALOG to our text asking for it", wordingVersion: CATALOG_TEXT_CONSENT_VERSION, response: text.trim().slice(0, 40) });
      const { replyToCatalogText } = await import("@/lib/catalog-send");
      await replyToCatalogText(from, {
        optedOut: false,
        send: (to, b, media) => sendMessage({ to, body: b, ...(media?.length ? { mediaUrls: media } : {}), kind: "system", event: "catalog_reply", customerId: customer?.id }),
      }).catch((e) => console.error("[catalog reply]", (e as Error).message));
    }
  }

  // Forward a copy to the owner (not for STOP/START, which Twilio handles, and not the owner's own texts).
  let forwarded = false;
  const fwd = toE164(settings.smsForwardPhone);
  // Deep check Nov 29 08:58 D22: Twilio's retry of a text already forwarded (a YES with nothing waiting, a JOIN when
  // already signed up: they leave no record, so they are "resumed") is not forwarded a second time
  const fwdBody = `Text to Hup Up Attractions from ${customer?.name ? `${customer.name} ${formatPhone(from)}` : formatPhone(from)}: ${text || "(no text)"}${mediaUrls.length ? ` [${mediaUrls.length} photo${mediaUrls.length > 1 ? "s" : ""}, see admin]` : ""}`;
  const forwardedBefore =
    resume && fwd
      ? (await db.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.toNumber, fwd), eq(schema.messages.event, "owner_forward"), eq(schema.messages.body, fwdBody), gte(schema.messages.createdAt, resume.at))).limit(1)).length > 0
      : false;
  if (!forwardedBefore && settings.smsForwardEnabled && fwd && fwd !== from && keyword !== "stop" && keyword !== "start" && !((keyword === "yes" || keyword === "join") && (effects.sendReenrolled || effects.sendPromoEnrolled || effects.sendPromoConfirm))) {
    const r = await sendMessage({
      to: fwd,
      body: fwdBody,
      kind: "system",
      event: "owner_forward",
    });
    forwarded = r.sent;
  }

  // Owner alert (Abraham): an email copy of every text to the hotline (not STOP/START/YES/JOIN keywords), photos as a link
  if (!keyword || keyword === "help") await emailIncomingText({ from, body: text, mediaUrls, at: new Date() }).catch((e) => console.error("incoming text email failed", e));
  return { messageId: row.id, keyword, reply, forwarded };
}

/** Twilio message status callback. */
export async function handleSmsStatus(body: Record<string, string>, messageId: number | null = null) {
  if (!body.MessageSid) return;
  // Deep check 0600 M58: the row this text was saved as (from the signed status address). A run cut off right after
  // Twilio accepted the text never saved Twilio's id; it is saved now, so the text is not held and sent again.
  if (messageId && Number.isSafeInteger(messageId) && messageId > 0)
    await db.update(schema.messages).set({ twilioSid: body.MessageSid }).where(and(eq(schema.messages.id, messageId), isNull(schema.messages.twilioSid)));
  const status = body.MessageStatus || body.SmsStatus || "unknown";
  // Extra check E8 (Nov 27, 2026): Twilio's status notices can arrive out of order. A late "sent" never moves a text
  // that is already "delivered" (or failed) back; the update only applies while the saved status is still earlier.
  const rank = smsStatusRank(status);
  const sameOrLater = SMS_STATUS_ORDER.filter((s) => s !== status && smsStatusRank(s) >= rank);
  // Deep check 11-28 N2: "failed" written by our own 15-minute sweep (cut off while being handed to Twilio, result
  // unknown, no Twilio error code) is only a guess: Twilio's own status (delivered, sent...) always replaces it
  const ourGuess = and(eq(schema.messages.status, "failed"), isNull(schema.messages.errorCode), like(schema.messages.errorMessage, `${CUT_OFF_GUESS}%`));
  await db
    .update(schema.messages)
    .set({
      status,
      errorCode: body.ErrorCode || null,
      ...(body.ErrorCode ? { errorMessage: body.ErrorMessage || `Twilio error ${body.ErrorCode}` } : { errorMessage: sql`CASE WHEN ${schema.messages.errorMessage} LIKE ${`${CUT_OFF_GUESS}%`} THEN NULL ELSE ${schema.messages.errorMessage} END` }),
    })
    .where(
      and(
        eq(schema.messages.twilioSid, body.MessageSid),
        // an unknown status (or one the order doesn't list) is saved as before
        rank < 0 || !sameOrLater.length ? undefined : or(isNull(schema.messages.status), notInArray(schema.messages.status, sameOrLater), ourGuess),
      ),
    );
}

/** Twilio's message statuses, earliest first; the last four are final. */
export const SMS_STATUS_ORDER = ["accepted", "scheduled", "queued", "sending", "sent", "receiving", "received", "read", "delivered", "undelivered", "failed", "canceled"];
export function smsStatusRank(s: string | null | undefined): number {
  const i = SMS_STATUS_ORDER.indexOf(String(s ?? ""));
  if (i < 0) return -1;
  return Math.min(i, SMS_STATUS_ORDER.indexOf("delivered")); // delivered, undelivered, failed and canceled rank the same
}
