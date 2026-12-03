/**
 * New plan F8 and the future-phase item D (Complete Rental System spec #30-33, Employee/Driver App spec p.4), Dec 3,
 * 2026: click-to-call. The phone company first rings a staff phone; when it is answered it calls the customer and
 * joins the two, showing the business's callback number (Admin, Business Numbers), never the staff member's own phone.
 * The same bridge is ready for the driver app's masked calls later.
 *
 * MONEY: it costs money per call (two phone legs at about $0.0140 a minute each, Twilio list price; confirm on
 * twilio.com/pricing), so the Admin switch clickToCallOn is Off and stays Off until Abraham says yes. Owner only.
 * No words are played to anyone (no new customer wording): the staff member hears the customer's phone ringing.
 * Never on Shabbes or Yom Tov, never from a preview with the write guard on, never to a hidden or foreign number.
 */
import { businessNumber } from "@/lib/business-numbers";
import { usPhone } from "@/lib/phone";

export type BridgeResult = { ok: true; sid: string } | { ok: false; reason: "off" | "bad_staff" | "bad_customer" | "same" | "rest" | "preview" | "no_twilio" | "failed" };

/** The XML the staff leg runs once answered: call the customer with the business number shown. Pure, for tests. */
export function bridgeTwiml(customer: string, callerId: string, ringSeconds = 30): string {
  const secs = Math.min(60, Math.max(10, Math.round(ringSeconds) || 30));
  return `<Response><Dial callerId="${callerId}" timeout="${secs}"><Number>${customer}</Number></Dial></Response>`;
}

export function clickToCallOn(s: Record<string, unknown> | null | undefined): boolean {
  return s?.clickToCallOn === true || s?.clickToCallOn === "true";
}

/** A32: may this staff role place business-number calls? The Owner always; the secretary only when chosen. */
export function mayClickToCall(s: Record<string, unknown> | null | undefined, role: string): boolean {
  return role === "owner" || (role === "secretary" && s?.clickToCallWho === "owner_secretary");
}

/** Admin-facing reason for each refusal (Owner screens only; no customer sees these). */
export const BRIDGE_REASON: Record<Exclude<BridgeResult, { ok: true }>["reason"], string> = {
  off: "Click-to-call is off (Settings, Phone: Click-to-Call). It costs money per call, so it waits for Abraham's yes.",
  bad_staff: "The staff phone is not a US or Canada number.",
  bad_customer: "The customer's number is hidden, foreign or not a US or Canada number.",
  same: "The staff phone and the customer's number are the same.",
  rest: "Not on Shabbos or Yom Tov.",
  preview: "Not from the preview site.",
  no_twilio: "The phone company is not connected here.",
  failed: "The phone company refused the call. Nothing was charged to the customer.",
};

/**
 * Ring the staff phone, then the customer. Checks every rule before any call is placed; returns why not.
 * `deps` lets tests pass the settings, clock and phone client.
 */
export async function bridgeCall(
  input: { staffPhone: string; customerPhone: string },
  deps: {
    settings?: Record<string, unknown>;
    now?: Date;
    client?: { calls: { create: (p: Record<string, unknown>) => Promise<{ sid: string }> } } | null;
    from?: string | null;
  } = {},
): Promise<BridgeResult> {
  const settings = deps.settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (!clickToCallOn(settings)) return { ok: false, reason: "off" };
  const staff = usPhone(input.staffPhone);
  if (!staff) return { ok: false, reason: "bad_staff" };
  const customer = usPhone(input.customerPhone);
  if (!customer) return { ok: false, reason: "bad_customer" };
  if (staff === customer) return { ok: false, reason: "same" };
  if ((await import("@/lib/sms")).restNow(deps.now ?? new Date())) return { ok: false, reason: "rest" };
  if ((await import("@/lib/preview-write-guard")).previewRefuses("click-to-call")) return { ok: false, reason: "preview" };
  const client = deps.client !== undefined ? deps.client : ((await import("@/lib/twilio-client")).getTwilio() as never);
  const from = deps.from !== undefined ? deps.from : (process.env.TWILIO_PHONE_NUMBER ?? null);
  if (!client || !from) return { ok: false, reason: "no_twilio" };
  try {
    const twiml = bridgeTwiml(customer, businessNumber(settings, "callbackCallerId"), Number(settings.clickToCallRingSeconds ?? 30));
    const call = await client.calls.create({ to: staff, from, twiml });
    return { ok: true, sid: call.sid };
  } catch (e) {
    console.error("[click-to-call] the call was refused", e);
    return { ok: false, reason: "failed" };
  }
}
