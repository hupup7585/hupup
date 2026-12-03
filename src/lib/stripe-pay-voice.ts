import { codeSwitch } from "@/lib/code-switches";
import { signingSecret } from "@/lib/secret";
import { paymentTiming } from "@/lib/payment-timing";
import twilio from "twilio";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config, BUSINESS_NAME } from "@/lib/config";
import { PAYMENT_HOLD_MINUTES, getPaymentGroup, markGroupPaid, orderNumber } from "@/lib/orders";
import { RECEIPT_APPROVED, sendPhoneReceipt } from "@/lib/phone-receipt";
import { ensureGroupPriced } from "@/lib/order-pricing";
import { loadPromptOverrides, promptAudio, promptText, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";
import { stripePhonePayMode, payLast4, verifyPaySip } from "@/lib/phone-pay";
import { paymentReceivedNotices, recordPaymentResult } from "@/lib/payment-result";
import { linkHoldMinutes } from "@/lib/settings";

/**
 * The payment subaccount's side of the call (Abraham, Nov 12, 2026): Twilio <Pay> with the Stripe Pay Connector.
 * Requests come only from the payment subaccount (signature checked with TWILIO_PAY_AUTH_TOKEN in the route). The
 * card digits are collected and sent to Stripe by Twilio; we only see the masked number and keep its last 4.
 * Nothing here logs request bodies.
 */
type VR = InstanceType<typeof twilio.twiml.VoiceResponse>;
/** Card tries inside one hand-off to the Stripe keypad (each hand-off counts as this many tries of the call's limit). */
export const MAX_TRIES = 3;

const voice = () => ({ voice: config.voice() as never, language: "en-US" as const });
const payUrl = (action: string, q: Record<string, string | number>) => `${config.baseUrl()}/api/pay-voice/${action}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)])).toString()}`;

/** Token for the follow-up steps on this payment leg (order + the subaccount's call). */
// Deep check T31: a hand-off allowed fewer than MAX_TRIES card tries signs its limit into the token too
const tok = (orderId: number, sid: string, max = MAX_TRIES) =>
  createHmac("sha256", signingSecret()).update(`pay-leg:${orderId}:${sid}${max < MAX_TRIES ? `:${max}` : ""}`).digest("hex").slice(0, 32);
function tokOk(orderId: number, sid: string, t: string | null, max = MAX_TRIES) {
  if (!t) return false;
  const a = Buffer.from(tok(orderId, sid, max));
  const b = Buffer.from(t);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The amount this <Pay> charges, signed into its result address (Hark's payment check, Nov 27, 2026, bug 5): the
 * result records what Stripe charged, never the amount still due when the result arrives (the hold could have been
 * released in between, which recorded $0 for a real charge).
 */
const amountTok = (orderId: number, sid: string, cents: number) => createHmac("sha256", signingSecret()).update(`pay-amount:${orderId}:${sid}:${cents}`).digest("hex").slice(0, 32);
/** For tests: the signed amount on a result address. */
export const _payAmountToken = (orderId: number, sid: string, cents: number) => amountTok(orderId, sid, cents);
export function chargedCents(orderId: number, sid: string, c: string | null, ca: string | null): number | null {
  const cents = Number(c);
  if (!c || !ca || !Number.isInteger(cents) || cents <= 0) return null;
  const a = Buffer.from(amountTok(orderId, sid, cents));
  const b = Buffer.from(ca);
  return a.length === b.length && timingSafeEqual(a, b) ? cents : null;
}

/** Pay drafts are heard only on the Owner's own test calls until he approves them (live mode needs them approved). */
function line(prompts: PromptOverrides, key: PromptKey) {
  return promptText(prompts, key);
}

/**
 * Hotline Deep Check A item 35 (Dec 2026): the keypad payment lines play their uploaded recording (Phone Recordings),
 * like every hotline line; the computer voice only when none is chosen (they were always the computer voice).
 */
function speak(target: { say: (attrs: never, text: string) => unknown; play: (url: string) => unknown }, prompts: PromptOverrides, key: PromptKey) {
  const audio = promptAudio(prompts, key);
  if (audio) target.play(audio);
  else target.say(voice() as never, line(prompts, key));
}
/** Wrong keys after a decline before the call goes back to the hotline (its payment link menu). */
const DECLINED_REPLAYS = 3;

async function payTwiml(vr: VR, orderId: number, sid: string, tries: number, prompts: PromptOverrides, max = MAX_TRIES) {
  const group = await getPaymentGroup(orderId);
  if (!group || group.primary.order.status !== "PENDING_PAYMENT") {
    vr.hangup();
    return vr;
  }
  const waiting = group.orders.filter((d) => d.order.status === "PENDING_PAYMENT").map((d) => d.order.id);
  await ensureGroupPriced(waiting);
  // The rentals stay held for the whole payment: every try starts a fresh hold (Abraham, Nov 12, 2026)
  // Deep check 09:00 P6: a hold that already ended is renewed only when the whole order is still free (locked check,
  // as on the Sola path, M7); someone else booked it meanwhile: no card entry, the call goes back (not charged)
  const { renewPaymentHold } = await import("@/lib/ivr/flow");
  if ((await renewPaymentHold(waiting, await linkHoldMinutes("phone"))).length) {
    vr.hangup();
    return vr;
  }
  // B-20 phone: the deposit still missing while the phone deposit is live (Admin switch, deposits on, spoken deposit line
  // approved); otherwise the whole amount due, as today. The result records the signed amount charged here
  const fresh = (await getPaymentGroup(orderId))!;
  const { phoneChargeCents } = await import("@/lib/phone-deposit");
  const { getSettings } = await import("@/lib/settings");
  const due = fresh.due <= 0 ? fresh.due : phoneChargeCents(fresh, (await getSettings()) as unknown as Record<string, unknown>, prompts);
  if (due <= 0) {
    vr.hangup();
    return vr;
  }
  // Deep check M19 / 09:00 P5: never record card numbers. The recording runs on the caller's hotline call (main
  // account), so it is paused there before this payment line is dialed (flow.ts "pay-keypad") and resumed after
  // ("pay-done"); this subaccount call is never recorded
  const pay = vr.pay({
    paymentConnector: await (await import("@/lib/stripe-backup")).backupConnector(), // Q22: the name saved in Admin, else Vercel's
    chargeAmount: (due / 100).toFixed(2),
    currency: "usd",
    input: "dtmf",
    securityCode: true,
    postalCode: "true",
    maxAttempts: 2,
    timeout: paymentTiming("stripePayCardWaitSeconds"),
    description: `${BUSINESS_NAME} order #${orderNumber(orderId)}`,
    action: payUrl("result", { o: orderId, n: tries, ...(max < MAX_TRIES ? { m: max } : {}), t: tok(orderId, sid, max), c: due, ca: amountTok(orderId, sid, due) }),
  });
  speak(pay.prompt({ for: "payment-card-number" }) as never, prompts, "pay_card_number");
  speak(pay.prompt({ for: "expiration-date" }) as never, prompts, "pay_expiration");
  speak(pay.prompt({ for: "security-code" }) as never, prompts, "pay_security_code");
  speak(pay.prompt({ for: "postal-code" }) as never, prompts, "pay_postal_code");
  speak(pay.prompt({ for: "payment-processing" }) as never, prompts, "pay_processing");
  return vr;
}

/** "Sorry, that card did not go through. To try again, press 1. ... press 2." (pound arrives as a key, not as no key) */
function declinedMenu(vr: VR, orderId: number, sid: string, tries: number, max: number, prompts: PromptOverrides, r: number) {
  const g = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: paymentTiming("stripePayRetryWaitSeconds"), finishOnKey: "", action: payUrl("retry", { o: orderId, n: tries, ...(max < MAX_TRIES ? { m: max } : {}), ...(r ? { r } : {}), t: tok(orderId, sid, max) }), method: "POST" });
  speak(g as never, prompts, "pay_declined");
  vr.hangup();
}

export async function handlePayVoice(action: string, query: URLSearchParams, body: Record<string, string>): Promise<string> {
  const vr = new twilio.twiml.VoiceResponse();
  const prompts = await loadPromptOverrides();
  const sid = body.CallSid ?? "";
  // Sola PhonePay (Abraham, Nov 14, 2026): a signed hand-over from the hotline is dialed straight to PhonePay with the
  // digits from Admin. The PIN comes only from SOLA_PHONEPAY_PIN and is never logged. If PhonePay doesn't answer, the
  // backup number is tried once; then the call ends here and the caller is back on the hotline (payment link).
  if (body["SipHeader_X-Hup-Mode"] === "phonepay" || action === "phonepay-backup") {
    if (process.env.TWILIO_PAY_ACCOUNT_SID && body.AccountSid !== process.env.TWILIO_PAY_ACCOUNT_SID) {
      vr.hangup();
      return vr.toString();
    }
    const { buildSendDigits, phonePayDialTwiml, verifyPhonePaySip } = await import("@/lib/sola-phonepay");
    const { getSettings } = await import("@/lib/settings");
    const s = await getSettings();
    const pin = process.env.SOLA_PHONEPAY_PIN ?? "";
    if (action === "phonepay-backup") {
      const o = Number(query.get("o") || 0);
      const cents = Number(query.get("c"));
      const custom = query.get("k") === "custom";
      const answered = body.DialCallStatus === "completed" || body.DialCallStatus === "answered";
      if (answered || (!o && !custom) || !cents || !tokOk(o, sid, query.get("t")) || !pin) {
        vr.hangup();
        return vr.toString();
      }
      phonePayDialTwiml(vr, s.solaPhonePayBackup, buildSendDigits(custom ? s.solaPhonePayCustomDigits : s.solaPhonePayDigits, { pin, amountCents: cents, orderNumber: o ? orderNumber(o) : "" }), null);
      vr.hangup();
      return vr.toString();
    }
    const v = verifyPhonePaySip(body);
    if (!v || !s.solaPhonePayOn || !pin) {
      vr.hangup();
      return vr.toString();
    }
    // Remember this leg on the try, so the hotline can hang it up for sure (Abraham, Nov 15, 2026)
    if (sid) {
      const { and, desc, eq, isNull } = await import("drizzle-orm");
      const [open] = await db
        .select({ id: schema.phonepayAttempts.id })
        .from(schema.phonepayAttempts)
        .where(and(eq(schema.phonepayAttempts.callSid, v.mainCallSid), isNull(schema.phonepayAttempts.endedAt)))
        .orderBy(desc(schema.phonepayAttempts.id))
        .limit(1);
      if (open) await db.update(schema.phonepayAttempts).set({ payLegSid: sid }).where(eq(schema.phonepayAttempts.id, open.id));
    }
    const custom = v.kind === "custom";
    const digits = buildSendDigits(custom ? s.solaPhonePayCustomDigits : s.solaPhonePayDigits, { pin, amountCents: v.cents, orderNumber: v.orderId ? orderNumber(v.orderId) : "" });
    phonePayDialTwiml(vr, s.solaPhonePayNumber, digits, payUrl("phonepay-backup", { o: v.orderId, c: v.cents, k: v.kind, t: tok(v.orderId, sid) }));
    return vr.toString();
  }
  const { getSettings } = await import("@/lib/settings");
  // Q22: the Stripe backup (On in Admin) uses this keypad too, when Sola's payment line is down
  if ((stripePhonePayMode(process.env, await getSettings()) === "off" && !(await (await import("@/lib/stripe-backup")).backupActive())) || (process.env.TWILIO_PAY_ACCOUNT_SID && body.AccountSid !== process.env.TWILIO_PAY_ACCOUNT_SID)) {
    vr.hangup();
    return vr.toString();
  }

  if (action === "incoming") {
    // The hotline handed the call over with the order in signed SIP headers
    const v = verifyPaySip(body);
    if (!v) {
      vr.hangup();
      return vr.toString();
    }
    // Q22: as the Stripe backup (Sola is the phone's processor), Sola is checked for the order first: nobody pays twice
    if ((await getSettings()).phoneCardProvider !== "stripe" && (await (await import("@/lib/stripe-backup")).solaPaidOrPending(v.orderId))) {
      vr.hangup();
      return vr.toString();
    }
    // Payments deep check item 16: Admin can lower the tries per hand-off (1 to 3; the lower limit is signed like T31)
    return (await payTwiml(vr, v.orderId, sid, 1, prompts, Math.min(v.maxTries, paymentTiming("stripePayMaxTries")))).toString();
  }

  const orderId = Number(query.get("o"));
  const mq = Number(query.get("m"));
  const max = mq === 1 || mq === 2 ? mq : MAX_TRIES; // T31: this hand-off's own limit (signed in t)
  if (!orderId || !tokOk(orderId, sid, query.get("t"), max)) {
    vr.hangup();
    return vr.toString();
  }
  const tries = Number(query.get("n") || 1);

  if (action === "result") {
    const result = body.Result ?? "";
    const last4 = payLast4(body.PaymentCardNumber);
    const group = await getPaymentGroup(orderId);
    const ids = group?.orders.map((d) => d.order.id) ?? [orderId];
    if (result === "success" && body.PaymentConfirmationCode) {
      const code = body.PaymentConfirmationCode;
      // Hotline Deep Check A item 34 (Dec 2026): the money is recorded FIRST, then the payment ID is claimed. Claiming
      // first meant a run that stopped between the two (an error, a time-out) left the ID claimed with no money on the
      // order, and a repeat of the result then counted nothing while the card was charged. markGroupPaid is safe to
      // repeat with the same reference (a reference already booked on a day is not counted again).
      const claimedInLog = async () =>
        (await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.stripe_keypad_claim' AND after->>'code' = ${code} LIMIT 1`)).rows.length > 0;
      const repeat = !group || group.orders.some((d) => d.order.stripePaymentId === code) || (await claimedInLog());
      if (!repeat && group) {
        const cents = chargedCents(orderId, sid, query.get("c"), query.get("ca")) ?? group.due;
        // Hark for Abraham, Nov 30, 2026, 10:23 PM: the Stripe payment id is saved as the payment's reference (Books and the
        // order's payment list), so staff never type it
        const waitedIds = group.orders.filter((d) => ["PENDING_PAYMENT", "HOLD", "CANCELLED"].includes(d.order.status)).map((d) => d.order.id); // Q19
        const counted = await markGroupPaid(orderId, cents, "stripe", code);
        // Duplicate protection: the payment ID is claimed on the days without one, in one atomic update. Bug 4 (Dec 1,
        // 2026): every day already carried another Stripe payment, so the new ID is claimed once in the activity log
        const claimed = await db.update(schema.orders).set({ stripePaymentId: code }).where(and(inArray(schema.orders.id, ids), isNull(schema.orders.stripePaymentId))).returning({ id: schema.orders.id });
        if (!claimed.length)
          await db.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`stripe-keypad:${code}`}))`);
            const seen = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.stripe_keypad_claim' AND after->>'code' = ${code} LIMIT 1`);
            if (!seen.rows.length) await tx.insert(schema.auditLog).values({ action: "payment.stripe_keypad_claim", entityType: "order", entityId: String(orderId), after: { code, orders: ids, note: "a further Stripe keypad charge on an order that already has a Stripe payment" } });
          });
        // Deep check 09:00 P32: money on an order already paid in full is an overpayment: the Owner is emailed to refund
        // it and the customer gets no second "paid" notice or receipt (as on the Sola paths). A result arriving twice at
        // the same moment: the second finds the reference booked (duplicate), so the notices go out once
        const fresh = counted.some((r) => !("duplicate" in r && r.duplicate) && !("overpaid" in r && r.overpaid));
        await recordPaymentResult(ids, "approved", last4, code, new Date(), body.PaymentCardType || null);
        // Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): finished after the Shabbos / Yom Tov cut-off: flagged for the Owner
        if (fresh) await (await import("@/lib/paid-after-cutoff")).flagPhonePaidAfterCutoff(waitedIds, cents, code, new Date());
        // Q22: taken as the Stripe backup (Sola is the phone's processor): logged, and the Owner is emailed
        if (fresh && (await getSettings()).phoneCardProvider !== "stripe") await (await import("@/lib/stripe-backup")).backupPaymentDone(orderId, cents, code, "phone").catch(() => null);
        // Abraham: once approved, the receipt replaces the short "payment received" email (not both)
        if (fresh) await paymentReceivedNotices(orderId, cents, { skipCustomerEmail: codeSwitch("phone_receipt", RECEIPT_APPROVED) && Boolean(group.primary.customer?.email) });
        // Our own receipt from info@ (draft: sent once Abraham approves the wording)
        // A late payment whose items were taken gets the "please call us" email instead of a receipt
        const after = await getPaymentGroup(orderId);
        if (fresh && !after?.orders.some((d) => d.order.status === "NEEDS_ATTENTION"))
          await sendPhoneReceipt(group.primary.customer?.email, { orderId, paidAt: new Date(), amountCents: cents, last4, name: group.primary.customer?.name }).catch(() => null);
      }
      speak(vr as never, prompts, "pay_success");
      vr.hangup(); // back to the hotline call, which carries on
      return vr.toString();
    }
    if (result === "caller-hung-up") return vr.toString();
    // Declined or not completed: recorded (with last 4 when there was a card), then try again or get the link
    if (body.PaymentError || result === "payment-connector-error" || last4) await recordPaymentResult(ids, "declined", last4, null);
    if (tries >= max) {
      vr.hangup(); // the hotline emails the payment link
      return vr.toString();
    }
    declinedMenu(vr, orderId, sid, tries, max, prompts, 0);
    return vr.toString();
  }

  if (action === "retry") {
    // Item 35: pound or a key that is not a choice is not "no key": the shared "not a valid selection" line and the
    // question again (a few times, then back to the hotline's payment link menu). 2, no key, or star: back to the hotline
    // (its payment link menu), as the line says.
    const d = body.Digits ?? "";
    if (d && d !== "1" && d !== "2" && d !== "*") {
      const r = Number(query.get("r") || 0) + 1;
      if (r >= DECLINED_REPLAYS) {
        vr.hangup();
        return vr.toString();
      }
      speak(vr as never, prompts, "not_valid");
      declinedMenu(vr, orderId, sid, tries, max, prompts, r);
      return vr.toString();
    }
    if (d === "1") {
      // Deep check Nov 27 (item 27): no new card try once the Shabbes / Yom Tov cut-off has started (back to the
      // hotline call, which plays its cut-off)
      const { bookingCutoff } = await import("@/lib/jewish-calendar");
      const { calendarNow } = await import("@/lib/clock");
      const st = await (await import("@/lib/settings")).getSettings();
      if (bookingCutoff(calendarNow(), st as never, (await import("@/lib/closing-line")).cutoffMinutesBeforeCandles(st as never)).cut) {
        vr.hangup();
        return vr.toString();
      }
      return (await payTwiml(vr, orderId, sid, tries + 1, prompts, max)).toString();
    }
    vr.hangup(); // 2, or no key: the hotline emails the payment link
    return vr.toString();
  }

  vr.hangup();
  return vr.toString();
}

/** For tests: the follow-up token. */
export const _payLegToken = tok;

