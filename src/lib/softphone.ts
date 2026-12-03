/**
 * A30 (Complete Rental System checklist p.24, Abraham's approved list Dec 3, 2026): the in-Admin phone bar (softphone).
 * Staff call out from the browser; the customer sees the business's callback number (Business Numbers), never a staff
 * member's own phone (CR-B87). Admin switch softphoneOn, Off: it costs money per minute (Twilio list price, confirm on
 * twilio.com/pricing: about $0.004 a minute for the browser leg plus about $0.014 a minute for the phone call).
 *
 * Who may use it follows Click-to-Call: Who May Call (Owner only to start). It needs three Twilio values the Owner adds
 * as environment variables once he says yes (free to create in Twilio): TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and
 * TWILIO_TWIML_APP_SID (a TwiML App whose voice address is /api/voice-softphone). Until all are set, nothing works.
 * Never on Shabbes or Yom Tov; never to a hidden or foreign number; no words are played.
 */
import { businessNumber } from "@/lib/business-numbers";
import { usPhone } from "@/lib/phone";

type Env = Record<string, string | undefined>;
const liveEnv = (): Env => ({
  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
  TWILIO_API_KEY_SID: process.env.TWILIO_API_KEY_SID,
  TWILIO_API_KEY_SECRET: process.env.TWILIO_API_KEY_SECRET,
  TWILIO_TWIML_APP_SID: process.env.TWILIO_TWIML_APP_SID,
});

export const SOFTPHONE_IDENTITY_PREFIX = "hupup-staff-";

export function softphoneOn(s: Record<string, unknown> | null | undefined): boolean {
  return s?.softphoneOn === true || s?.softphoneOn === "true";
}

/** The Twilio values the phone bar needs are all set. */
export function softphoneEnvReady(env: Env = liveEnv()): boolean {
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET && env.TWILIO_TWIML_APP_SID);
}

/** The browser's name on the phone company's side: one per staff account (the Owner without an account: "owner"). */
export const softphoneIdentity = (userId: number | null) => `${SOFTPHONE_IDENTITY_PREFIX}${userId ?? "owner"}`;

/** A one-hour access token that lets this browser place outgoing calls only (no incoming calls). */
export async function makeSoftphoneToken(identity: string, env: Env = liveEnv()): Promise<string | null> {
  if (!softphoneEnvReady(env)) return null;
  const twilio = (await import("twilio")).default;
  const { AccessToken } = twilio.jwt;
  const token = new AccessToken(env.TWILIO_ACCOUNT_SID!, env.TWILIO_API_KEY_SID!, env.TWILIO_API_KEY_SECRET!, { identity, ttl: 3600 });
  token.addGrant(new AccessToken.VoiceGrant({ outgoingApplicationSid: env.TWILIO_TWIML_APP_SID!, incomingAllow: false }));
  return token.toJwt();
}

export type SoftphoneOutResult = { ok: true; xml: string; to: string } | { ok: false; xml: string; reason: "off" | "not_staff" | "bad_number" | "rest" };
const REJECT = '<?xml version="1.0" encoding="UTF-8"?><Response><Reject/></Response>';

/**
 * The phone company asks what to do with a call from the phone bar: call the number typed, showing the business's
 * callback number. Every rule is checked again here (the browser is never trusted). Pure apart from the clock.
 */
export function softphoneOutTwiml(
  input: { from: string | null | undefined; to: string | null | undefined },
  settings: Record<string, unknown>,
  restNow: boolean,
): SoftphoneOutResult {
  if (!softphoneOn(settings)) return { ok: false, xml: REJECT, reason: "off" };
  if (!String(input.from ?? "").startsWith(`client:${SOFTPHONE_IDENTITY_PREFIX}`)) return { ok: false, xml: REJECT, reason: "not_staff" };
  const to = usPhone(input.to ?? "");
  if (!to) return { ok: false, xml: REJECT, reason: "bad_number" };
  if (restNow) return { ok: false, xml: REJECT, reason: "rest" };
  const callerId = businessNumber(settings, "callbackCallerId");
  const secs = Math.min(60, Math.max(10, Math.round(Number(settings.clickToCallRingSeconds ?? 30)) || 30));
  return { ok: true, to, xml: `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${callerId}" timeout="${secs}"><Number>${to}</Number></Dial></Response>` };
}
