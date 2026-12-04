import { signingSecret } from "@/lib/secret";
import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";

/**
 * Sensitive switches (Hark's Phases 1-3 review, item 9, Nov 26, 2026): turning ON call recording, the paid Google voice,
 * PhonePay or the Stripe card provider needs a fresh code sent to the Owner's own phone (and email when set up) plus a
 * typed confirmation, so nobody turns on something that costs money or records callers by a stray click or on a
 * device left signed in. Turning them OFF is never blocked. The check runs only while the Owner switch
 * "sensitiveSwitchGuard" is on: locked on since Q62 (Abraham, Dec 1, 2026, 10:32 PM ET), it cannot be switched off.
 */
export const SENSITIVE_SWITCHES = {
  callRecording: { label: "call recording", phrase: "TURN ON CALL RECORDING" },
  googleLiveVoice: { label: "the paid Google voice", phrase: "TURN ON GOOGLE VOICE" },
  makeRecordingOn: { label: "Make Recording with the paid Google voice", phrase: "TURN ON MAKE RECORDING" }, // M3 alternative (Dec 3, 2026)
  solaPhonePayOn: { label: "card payments on the phone (PhonePay)", phrase: "TURN ON PHONEPAY" },
  stripeProvider: { label: "Stripe as the phone card provider", phrase: "USE STRIPE" },
  liveRefundsOn: { label: "live refunds (real money back to cards)", phrase: "TURN ON LIVE REFUNDS" },
  routeGoogleTimesOn: { label: "the Google drive-time check (Google charges per check)", phrase: "TURN ON GOOGLE ROUTES" }, // Admin idea #6
  studioPhoneRecordOn: { label: "recording slots by phone (the phone company charges for the minutes)", phrase: "TURN ON PHONE RECORDING" }, // Recording Studio item 36
  // O-20: a switch that was in the code and texts customers, records callers, costs money or changes texting consent
  codeSwitchOn: { label: "a switch that texts customers, costs money or changes texting consent", phrase: "TURN ON THIS SWITCH" },
} as const;
export type SensitiveSwitch = keyof typeof SENSITIVE_SWITCHES;

/**
 * Decided item A10 (Q62, Dec 1, 2026): the safety check cannot be switched off and asks for the code and the typed
 * words (the decision, "both"). The listed alternative, a selector (guardConfirmMode, Owner): "code" (the code only) or
 * "typed" (the typed words only). Switches that move real money (PhonePay, Stripe, live refunds) always ask for both.
 */
export type ConfirmMode = "both" | "code" | "typed";
export const MONEY_SWITCHES: ReadonlySet<string> = new Set(["solaPhonePayOn", "stripeProvider", "liveRefundsOn"]);
export function confirmMode(st: Record<string, unknown> | null | undefined, sw: string): ConfirmMode {
  if (MONEY_SWITCHES.has(sw)) return "both";
  const m = String(st?.guardConfirmMode ?? "both");
  return m === "code" || m === "typed" ? m : "both";
}

const KEY = "sensitiveSwitchCode";
const TTL_MIN = 10;
const MAX_TRIES = 5;
const hash = (code: string) => crypto.createHmac("sha256", signingSecret()).update(`switch:${code}`).digest("hex");
type Stored = { userId: number | null; sw: SensitiveSwitch; hash: string; exp: number; tries: number };

async function read(): Promise<Stored | null> {
  const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, KEY)).limit(1);
  const v = row?.value as Stored | null | undefined;
  return v && typeof v === "object" && "hash" in v ? v : null;
}
async function write(v: Stored | null, userId: number | null) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value: v as never, updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v as never, updatedAt: new Date(), updatedBy: userId } });
}

export async function guardOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return Boolean((await getSettings()).sensitiveSwitchGuard);
}

/** Send a fresh code for one switch to the Owner's own phone (and email). devCode only on a test site. */
export async function requestSwitchCode(userId: number | null, sw: SensitiveSwitch): Promise<{ ok: boolean; message: string; devCode?: string }> {
  if (!Object.hasOwn(SENSITIVE_SWITCHES, sw)) return { ok: false, message: "Unknown switch." }; // U17: "constructor" is not a switch
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await write({ userId, sw, hash: hash(code), exp: Date.now() + TTL_MIN * 60_000, tries: 0 }, userId);
  const text = `${BUSINESS_NAME} Admin: your code to turn on ${SENSITIVE_SWITCHES[sw].label} is ${code}. It expires in ${TTL_MIN} minutes. If you did not ask for it, ignore it.`;
  const { sendSms, sendEmail } = await import("@/lib/notify");
  const phone = config.adminPhone();
  const sms = phone ? await sendSms(phone, text, { kind: "system", event: "switch_code", log: false }).catch(() => ({ sent: false, dev: false })) : { sent: false, dev: false };
  const email = config.adminEmail() ? await sendEmail(config.adminEmail(), `${BUSINESS_NAME} Admin code`, text, [], { record: false }).catch(() => ({ sent: false })) : { sent: false };
  await db.insert(schema.auditLog).values({ userId, action: "settings.switch_code_sent", entityType: "settings", entityId: sw, after: { sms: sms.sent, email: email.sent } });
  const dev = "dev" in sms && sms.dev ? code : undefined;
  if (!sms.sent && !email.sent && !dev) return { ok: false, message: "The code could not be sent (texting and email are not set up). Set up texting or email to the Owner first." };
  return { ok: true, message: `A code was sent to the Owner's ${sms.sent ? "phone" : "email"}. It works for ${TTL_MIN} minutes.`, devCode: dev };
}

/** Check the code and the typed words for this switch. The code works once. */
export async function checkSwitchCode(userId: number | null, sw: SensitiveSwitch, code: string, typed: string, mode: ConfirmMode = "both"): Promise<string | null> {
  if (!Object.hasOwn(SENSITIVE_SWITCHES, sw)) return "Unknown switch.";
  if (MONEY_SWITCHES.has(sw)) mode = "both"; // A10: money switches always ask for both
  const want = SENSITIVE_SWITCHES[sw].phrase;
  if (mode !== "code" && (typed ?? "").trim().toUpperCase() !== want) {
    // WB-42: the words as Admin shows them (capitals today); any case is accepted
    const { getSettings } = await import("@/lib/settings");
    const style = ((await getSettings().catch(() => ({}))) as Record<string, unknown>).guardPhraseStyle;
    return `Type ${(await import("@/lib/switch-phrase")).shownPhrase(want, style)} in the box to confirm.`;
  }
  if (mode === "typed") {
    await db.insert(schema.auditLog).values({ userId, action: "settings.switch_confirmed_typed", entityType: "settings", entityId: sw, after: { mode } });
    return null;
  }
  const s = await read();
  if (!s || s.sw !== sw || s.exp < Date.now()) return "Ask for a new code first (Send me a code). Codes work for 10 minutes.";
  if (s.tries >= MAX_TRIES) return "Too many wrong codes. Ask for a new code.";
  // Deep check Nov 29 U17: the try is counted in one database step before the compare (guesses sent at the same moment
  // each use a try, as the API Keys page, S32), and the compare takes the same time whatever the code
  const [used] = await db
    .update(schema.appSettings)
    .set({ value: sql`jsonb_set(${schema.appSettings.value}, '{tries}', to_jsonb(COALESCE((${schema.appSettings.value}->>'tries')::int, 0) + 1))`, updatedAt: new Date() })
    .where(and(eq(schema.appSettings.key, KEY), sql`${schema.appSettings.value}->>'hash' = ${s.hash}`, sql`COALESCE((${schema.appSettings.value}->>'tries')::int, 0) < ${MAX_TRIES}`))
    .returning({ key: schema.appSettings.key });
  if (!used) return "Too many wrong codes. Ask for a new code.";
  const a = Buffer.from(hash((code ?? "").trim()), "hex");
  const b = Buffer.from(s.hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "That code is not right. Check the text and try again.";
  await write(null, userId); // used once
  return null;
}

/** For a switch being turned ON while the safety check is on: the reason it is refused, or null when allowed. */
export async function sensitiveRefusal(userId: number | null, sw: SensitiveSwitch, turningOn: boolean, form: { get(k: string): unknown }): Promise<string | null> {
  if (!turningOn) return null;
  // new plan WF-12-7: a paid feature also needs the Owner's approval date (switch, Off = as today)
  {
    const { getSettings } = await import("@/lib/settings");
    const { paidApprovalRefusal } = await import("@/lib/feature-approvals");
    const no = paidApprovalRefusal((await getSettings()) as unknown as Record<string, unknown>, sw, true);
    if (no) return no;
  }
  if (!(await guardOn())) return null;
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return checkSwitchCode(userId, sw, String(form.get("switchCode") ?? ""), String(form.get("switchTyped") ?? ""), confirmMode(st, sw));
}
