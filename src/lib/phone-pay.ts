import { signingSecret } from "@/lib/secret";
import { createHmac, timingSafeEqual } from "node:crypto";
import { toE164 } from "@/lib/phone";

/**
 * Pay by keypad during the call, through Stripe (Abraham, Nov 12, 2026). Sola stays for website payments.
 *
 * How it works:
 *  - After the full order read-back, the main hotline call is passed (Dial to a SIP domain) to a separate Twilio
 *    subaccount used only for payments, with PCI mode on there and the Stripe Pay Connector installed. The main
 *    account and its logs stay as they are; PCI mode is never turned on there.
 *  - In the subaccount, Twilio <Pay> collects card number, expiration, security code and billing ZIP by keypad and
 *    charges the order total (items + delivery + tax) through Stripe. The card digits stay inside Twilio Pay: our
 *    server only ever receives Twilio's masked number, and only its last 4 digits are kept.
 *  - The result posts back to /api/pay-voice: Paid or Declined on the order with date and time, the Stripe payment ID
 *    and last 4. When the payment leg ends, the main call continues; if the order isn't paid, the Sola payment link
 *    is emailed instead (texted too once Twilio approves texting).
 *
 * Who hears it: STRIPE_PHONE_PAY_MODE. "owner_test" = only calls from the Owner's own phone (ADMIN_PHONE), for
 * Abraham's Stripe test-mode call; every other caller gets the payment link as before. "live" only after Abraham
 * approves a real test and the pay prompts. It also needs the subaccount settings below in Vercel.
 *
 * Vercel variables the code reads (Abraham/Hark add the values; never in chat):
 *   TWILIO_PAY_ACCOUNT_SID   the payment subaccount's Account SID
 *   TWILIO_PAY_AUTH_TOKEN    the payment subaccount's Auth Token (checks that requests really come from it)
 *   TWILIO_PAY_SIP_DOMAIN    the subaccount's SIP domain, e.g. hupup-pay.sip.twilio.com
 *   TWILIO_PAY_SIP_USERNAME  a credential on that SIP domain's credential list
 *   TWILIO_PAY_SIP_PASSWORD  its password
 *   TWILIO_PAY_CONNECTOR     the Stripe Pay Connector's unique name in the subaccount (default "Stripe_Connector")
 * The Stripe keys are connected inside Twilio's Stripe Pay Connector; this code doesn't read them.
 */
export type PhonePayMode = "off" | "owner_test" | "live";
/** Abraham, Nov 14, 2026: Sola PhonePay is the main phone payment; Stripe stays built as a backup, off by default. */
export function stripePhonePayMode(env: Record<string, string | undefined> = process.env, s?: { phoneCardProvider?: string }): PhonePayMode {
  // Test numbers only: from Vercel (STRIPE_PHONE_PAY_MODE=owner_test) or when the Owner picks Stripe in Admin
  // (Abraham, Nov 15, 2026). "live" needs Abraham's OK on Stripe live mode and a code change.
  return env.STRIPE_PHONE_PAY_MODE === "owner_test" || s?.phoneCardProvider === "stripe" ? "owner_test" : "off";
}
/** Read at call time (see stripePhonePayMode). Kept for older code paths. */
export const STRIPE_PHONE_PAY_MODE: PhonePayMode = "off";

export const PAY_ENV_NAMES = ["TWILIO_PAY_ACCOUNT_SID", "TWILIO_PAY_AUTH_TOKEN", "TWILIO_PAY_SIP_DOMAIN", "TWILIO_PAY_SIP_USERNAME", "TWILIO_PAY_SIP_PASSWORD"] as const;

export function phonePayConfigured(env: Record<string, string | undefined> = process.env) {
  return PAY_ENV_NAMES.every((k) => Boolean(env[k]));
}

/** Does this caller get keypad payment right after the read-back? */
export function keypadPayFor(callerFrom: string | null | undefined, mode: PhonePayMode = stripePhonePayMode(), env: Record<string, string | undefined> = process.env, testNumbers = "", ownerFallback = "+18457777585"): boolean {
  if (mode === "off" || !phonePayConfigured(env)) return false;
  if (mode === "live") return true;
  const caller = toE164(callerFrom);
  // Deep check Dec 2 item 24: with no ADMIN_PHONE, the Owner's phone from Admin ("ownerPhoneFallback", today's number)
  const list = [toE164(env.ADMIN_PHONE) ?? toE164(ownerFallback) ?? "+18457777585", ...testNumbers.split(/[\n,;]+/).map((x) => toE164(x.trim()))];
  return Boolean(caller && list.includes(caller));
}

/** Older name kept for the read-back step. */
export function keypadPayOn() {
  return stripePhonePayMode() === "live" && phonePayConfigured();
}

export const payConnector = (env: Record<string, string | undefined> = process.env) => env.TWILIO_PAY_CONNECTOR || "Stripe_Connector";

/** The order travels to the subaccount in SIP headers, signed so it can't be changed on the way. */
// Deep check T31: a hand-off with fewer card tries than the keypad's own 3 (the Owner's tries per call is 1 or 2, or
// part of it is used) carries its limit, signed with the order, so it can't be raised on the way
const sigFor = (orderId: number, callSid: string, maxTries = 3) =>
  createHmac("sha256", signingSecret()).update(`phone-pay:${orderId}:${callSid}${maxTries < 3 ? `:${maxTries}` : ""}`).digest("hex").slice(0, 32);

export function paySipUri(orderId: number, callSid: string, env: Record<string, string | undefined> = process.env, maxTries = 3): string {
  const max = Number.isInteger(maxTries) && maxTries >= 1 && maxTries < 3 ? maxTries : 3;
  return `sip:pay@${env.TWILIO_PAY_SIP_DOMAIN}?X-Hup-Order=${orderId}&X-Hup-Call=${encodeURIComponent(callSid)}${max < 3 ? `&X-Hup-Max=${max}` : ""}&X-Hup-Sig=${sigFor(orderId, callSid, max)}`;
}

export function verifyPaySip(body: Record<string, string>): { orderId: number; mainCallSid: string; maxTries: number } | null {
  const orderId = Number(body["SipHeader_X-Hup-Order"]);
  const mainCallSid = body["SipHeader_X-Hup-Call"] ?? "";
  const sig = body["SipHeader_X-Hup-Sig"] ?? "";
  const maxRaw = body["SipHeader_X-Hup-Max"];
  const maxTries = maxRaw === undefined ? 3 : Number(maxRaw);
  if (!Number.isInteger(orderId) || orderId <= 0 || !mainCallSid || !sig) return null;
  if (maxRaw !== undefined && !(maxTries === 1 || maxTries === 2)) return null;
  const want = Buffer.from(sigFor(orderId, mainCallSid, maxTries));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? { orderId, mainCallSid, maxTries } : null;
}

/** Last 4 digits from Twilio's masked card number (e.g. "xxxx-xxxx-xxxx-1111"); never anything more. */
export function payLast4(masked: string | null | undefined): string | null {
  const m = /(\d{4})\D*$/.exec(masked ?? "");
  return m ? m[1] : null;
}

/** For Admin: Off / Owner test / Live, whether the subaccount is set up, and Stripe test or live mode (from the key). */
export function phonePayStatus(env: Record<string, string | undefined> = process.env, mode: PhonePayMode = stripePhonePayMode()) {
  const k = env.STRIPE_READ_KEY || env.STRIPE_REFUNDS_KEY || env.STRIPE_DISPUTES_KEY || "";
  const stripe = /^(rk|sk)_test_/.test(k) ? "Stripe test mode" : /^(rk|sk)_live_/.test(k) ? "Stripe live mode" : "Stripe keys not in Vercel yet";
  const missing = PAY_ENV_NAMES.filter((n) => !env[n]);
  return {
    mode: mode === "off" ? "Off" : mode === "owner_test" ? "Owner test" : "Live",
    configured: missing.length === 0,
    missing,
    stripe,
  };
}
