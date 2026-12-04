import crypto from "node:crypto";
import twilio from "twilio";

/**
 * Recording Studio item 36: record by phone. The Owner calls the studio phone path (a Twilio number pointed at
 * /api/studio-phone/start), enters the PIN, and speaks; the recording is saved in the studio as a new file (Not in a
 * Slot Yet). It costs money, so it stays Off (studioPhoneRecordOn, with the safety check). Price (Twilio list prices):
 * about $0.0085 a minute for the incoming call and $0.0025 a minute for recording; a number of its own would be about
 * $1.15 a month (the hotline number can be used instead).
 *
 * These spoken words are heard only by the Owner (never by customers); they are listed in the report for Abraham's OK.
 */
export const PHONE_RECORD_PRICE = "Twilio: about $0.0085 a minute for the call and $0.0025 a minute for recording (a separate phone number about $1.15 a month).";
export const PHONE_WORDS = {
  off: "Recording by phone is off. Goodbye.",
  pin: "Recording Studio. Please enter your PIN, then press pound.",
  wrong: "That PIN is not right.",
  locked: "That PIN is not right. Goodbye.",
  record: "Please speak after the tone. Press pound when you are done.",
  saved: "Thank you. The recording is saved in the Recording Studio, in Not in a Slot Yet. Goodbye.",
  nothing: "Nothing was recorded. Goodbye.",
} as const;
export const PIN_TRIES = 3;
export const MAX_SECONDS = 180;

const base = (b: string) => `${b}/api/studio-phone`;

/** The PIN the Owner set (4 to 8 digits), compared in constant time. A blank PIN never matches. */
export function pinMatches(typed: string, saved: unknown): boolean {
  const want = String(saved ?? "").trim();
  if (!/^\d{4,8}$/.test(want)) return false;
  const a = crypto.createHash("sha256").update(String(typed ?? "")).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

/** The phone instructions for one step: start, pin, saved. `save` downloads and keeps a finished recording. */
export async function phoneRecordStep(
  step: string,
  body: Record<string, string>,
  query: URLSearchParams,
  st: Record<string, unknown>,
  o: { baseUrl: string; voice: string; save: (recordingUrl: string, seconds: number) => Promise<void> },
): Promise<string> {
  const vr = new twilio.twiml.VoiceResponse();
  const say = (t: string) => vr.say({ voice: o.voice as never }, t);
  if (st.studioPhoneRecordOn !== true) {
    say(PHONE_WORDS.off);
    vr.hangup();
    return vr.toString();
  }
  if (step === "start") {
    const g = vr.gather({ numDigits: 8, finishOnKey: "#", timeout: 10, action: `${base(o.baseUrl)}/pin?tries=0`, method: "POST" });
    g.say({ voice: o.voice as never }, PHONE_WORDS.pin);
    vr.hangup();
  } else if (step === "pin") {
    const tries = Number(query.get("tries") ?? 0) + 1;
    if (!pinMatches(body.Digits ?? "", st.studioPhonePin)) {
      if (tries >= PIN_TRIES) {
        say(PHONE_WORDS.locked);
        vr.hangup();
      } else {
        say(PHONE_WORDS.wrong);
        const g = vr.gather({ numDigits: 8, finishOnKey: "#", timeout: 10, action: `${base(o.baseUrl)}/pin?tries=${tries}`, method: "POST" });
        g.say({ voice: o.voice as never }, PHONE_WORDS.pin);
        vr.hangup();
      }
    } else {
      say(PHONE_WORDS.record);
      vr.record({ maxLength: MAX_SECONDS, finishOnKey: "#", playBeep: true, trim: "trim-silence", action: `${base(o.baseUrl)}/saved`, method: "POST" });
      say(PHONE_WORDS.nothing);
      vr.hangup();
    }
  } else if (step === "saved") {
    const url = body.RecordingUrl ?? "";
    const secs = Number(body.RecordingDuration ?? 0);
    if (/^https:\/\/api\.twilio\.com\//.test(url) && secs > 0) {
      await o.save(url, secs);
      say(PHONE_WORDS.saved);
    } else say(PHONE_WORDS.nothing);
    vr.hangup();
  } else {
    vr.hangup();
  }
  return vr.toString();
}

/** Downloads the finished recording from Twilio (WAV) and keeps it as a new studio file. */
export async function saveTwilioRecording(recordingUrl: string, seconds: number, fetcher: typeof fetch = fetch) {
  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  const r = await fetcher(`${recordingUrl}.wav`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` } });
  if (!r.ok) throw new Error(`Twilio did not send the recording (${r.status}).`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const { saveStudioFile } = await import("@/lib/studio/store");
  const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  return saveStudioFile({ name: `Phone recording ${when}`, source: "mic", seconds, note: "Recorded by phone" }, bytes, null);
}
