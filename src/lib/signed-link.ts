import { signingSecret } from "@/lib/secret";
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

/** Private play links for voicemail alerts: signed with AUTH_SECRET, expire after `days` (default 14). No sign-in needed. */
const sign = (id: number, exp: number) => createHmac("sha256", signingSecret()).update(`voicemail:${id}:${exp}`).digest("hex").slice(0, 32);

export function voicemailPlayLink(id: number, days = 14, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + days * 86_400;
  return `${config.baseUrl()}/api/voicemail/play/${id}?exp=${exp}&sig=${sign(id, exp)}`;
}

export function verifyVoicemailLink(id: number, exp: string | null, sig: string | null, now = Date.now()): boolean {
  const e = Number(exp);
  if (!Number.isInteger(id) || !Number.isFinite(e) || !sig || e < now / 1000) return false;
  const want = Buffer.from(sign(id, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Phone line recordings (Abraham, Phone Recordings): a fixed signed link Twilio can play; no expiry, not guessable. */
const signPrompt = (id: number) => createHmac("sha256", signingSecret()).update(`prompt-recording:${id}`).digest("hex").slice(0, 32);

export function promptRecordingLink(id: number): string {
  return `${config.baseUrl()}/api/voice-audio/prompt/${id}?sig=${signPrompt(id)}`;
}

export function verifyPromptRecordingLink(id: number, sig: string | null): boolean {
  if (!Number.isInteger(id) || id <= 0 || !sig) return false;
  const want = Buffer.from(signPrompt(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * The customer's own invoice page (Abraham, Nov 15, 2026): a signed link, no sign-in, not guessable.
 * Deep check W-04 (Dec 2, 2026): the signature also covers the invoice's link version (v, raised by "Make a New Customer
 * Link", so older links stop working) and, when Bookkeeping sets a number of days, the time it stops working (e). With
 * version 0 and no days the link is exactly today's.
 */
const signInvoice = (id: number, v = 0, e = 0) => createHmac("sha256", signingSecret()).update(`invoice:${id}${v ? `:v${v}` : ""}${e ? `:e${e}` : ""}`).digest("hex").slice(0, 32);

export function invoiceCustomerLink(id: number, opts: { version?: number; exp?: number } = {}): string {
  const v = opts.version ?? 0;
  const e = opts.exp ?? 0;
  return `${config.siteUrl()}/invoice/${id}?t=${signInvoice(id, v, e)}${v ? `&v=${v}` : ""}${e ? `&e=${e}` : ""}`; // the real site address (item 7, Nov 25, 2026)
}

/** Is the signature right (for this version and end time)? The version and end time are checked by invoiceLinkState. */
export function verifyInvoiceLink(id: number, t: string | null | undefined, v: string | number | null | undefined = 0, e: string | number | null | undefined = 0): boolean {
  const vn = Number(v ?? 0) || 0;
  const en = Number(e ?? 0) || 0;
  if (!Number.isInteger(id) || id <= 0 || !t || !Number.isInteger(vn) || vn < 0 || !Number.isInteger(en) || en < 0) return false;
  const want = Buffer.from(signInvoice(id, vn, en));
  const got = Buffer.from(t);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** W-04: "ok", "bad" (not ours, or an older version), or "expired" (signed, the right version, past its end time). */
export function invoiceLinkState(id: number, q: { t?: string | null; v?: string | null; e?: string | null }, currentVersion: number, now = Date.now()): "ok" | "bad" | "expired" {
  if (!verifyInvoiceLink(id, q.t, q.v, q.e)) return "bad";
  if ((Number(q.v ?? 0) || 0) !== currentVersion) return "bad";
  const e = Number(q.e ?? 0) || 0;
  return e && e < now / 1000 ? "expired" : "ok";
}

/**
 * Option B (Abraham, Nov 15, 2026; off until the Owner turns it on): a changing line spoken in Achird by Google, made
 * when Twilio fetches it. Signed so only our own words can be turned into audio.
 */
const signLive = (text: string) => createHmac("sha256", signingSecret()).update(`live-voice:${text}`).digest("hex").slice(0, 32);
export function liveVoiceLink(text: string): string {
  return `${config.baseUrl()}/api/voice-audio/live?t=${Buffer.from(text).toString("base64url")}&sig=${signLive(text)}`;
}
export function verifyLiveVoiceLink(t: string | null, sig: string | null): string | null {
  if (!t || !sig) return null;
  const text = Buffer.from(t, "base64url").toString("utf8");
  const want = Buffer.from(signLive(text));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? text : null;
}

/** A delivery photo for a picture text: Twilio fetches it once; the link works for 30 minutes only (Abraham, Nov 16, 2026). */
const signPhoto = (id: number, exp: number) => createHmac("sha256", signingSecret()).update(`delivery-photo:${id}:${exp}`).digest("hex").slice(0, 32);
export function deliveryPhotoLink(id: number, now = Date.now(), ttlSeconds = 30 * 60): string {
  // delivery idea #4 (problemAlertPhotos "links", Off): the Owner's problem email gives a longer time (7 days)
  const exp = Math.floor(now / 1000) + Math.max(60, Math.min(ttlSeconds, 30 * 86_400));
  return `${config.baseUrl()}/api/media/delivery-photo/${id}?exp=${exp}&sig=${signPhoto(id, exp)}`;
}
export function verifyDeliveryPhotoLink(id: number, exp: number, sig: string | null, now = Date.now()): boolean {
  if (!sig || !Number.isInteger(id) || !Number.isFinite(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(signPhoto(id, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A file sent with a text (Abraham, Nov 16, 2026): Twilio fetches it; the link works for 24 hours. */
const signMsgFile = (id: number, exp: number) => createHmac("sha256", signingSecret()).update(`message-file:${id}:${exp}`).digest("hex").slice(0, 32);
/** `ttlSeconds`: 24 hours for Twilio's one-time MMS fetch; a link a customer reads in a text body lives 30 days (Z12). */
export function messageFileLink(id: number, now = Date.now(), ttlSeconds = 24 * 3600): string {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  return `${config.baseUrl()}/api/media/message-file/${id}?exp=${exp}&sig=${signMsgFile(id, exp)}`;
}
export function verifyMessageFileLink(id: number, exp: number, sig: string | null, now = Date.now()): boolean {
  if (!sig || !Number.isInteger(id) || !Number.isFinite(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(signMsgFile(id, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * The shared secret between the Cloudflare info@ email Worker and our site (Abraham, Nov 16, 2026). INBOUND_EMAIL_SECRET
 * when set; otherwise made from AUTH_SECRET, so the live build can give it to the Worker without anyone seeing it.
 */
export function inboundEmailSecret(env: Record<string, string | undefined> = process.env): string {
  if (env.INBOUND_EMAIL_SECRET) return env.INBOUND_EMAIL_SECRET;
  if (!env.AUTH_SECRET) return "";
  return createHmac("sha256", env.AUTH_SECRET).update("inbound-email:v1").digest("hex");
}

/** Unsubscribe link for promotional emails (Abraham, Nov 17, 2026): signed per address, never expires. */
const signUnsub = (email: string) => createHmac("sha256", signingSecret()).update(`unsubscribe:${email.toLowerCase()}`).digest("hex").slice(0, 32);
export function unsubscribeLink(email: string, base: string): string {
  return `${base.replace(/\/$/, "")}/unsubscribe?e=${encodeURIComponent(email.toLowerCase())}&s=${signUnsub(email)}`;
}
export function verifyUnsubscribe(email: string | null, sig: string | null): boolean {
  if (!email || !sig) return false;
  const want = Buffer.from(signUnsub(email));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * Household names (Abraham, Nov 25, 2026, 12:36): spoken by Google at the Owner's name speed (default 1.1). The rate is
 * part of what is signed, so no one can ask our server for other words or another speed.
 */
const signName = (text: string, rate: string) => createHmac("sha256", signingSecret()).update(`name-voice:${rate}:${text}`).digest("hex").slice(0, 32);
export function nameVoiceLink(text: string, rate: number): string {
  const r = rate.toFixed(2);
  return `${config.baseUrl()}/api/voice-audio/name?t=${Buffer.from(text).toString("base64url")}&r=${r}&sig=${signName(text, r)}`;
}
export function verifyNameVoiceLink(t: string | null, r: string | null, sig: string | null): { text: string; rate: number } | null {
  if (!t || !r || !sig) return null;
  const text = Buffer.from(t, "base64url").toString("utf8");
  const want = Buffer.from(signName(text, r));
  const got = Buffer.from(sig);
  const rate = Number(r);
  return want.length === got.length && timingSafeEqual(want, got) && rate >= 0.5 && rate <= 2 ? { text, rate } : null;
}
