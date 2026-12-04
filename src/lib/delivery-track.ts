import { createHmac, timingSafeEqual } from "node:crypto";
import { signingSecret } from "@/lib/secret";
import { config } from "@/lib/config";

/**
 * W1 (Abraham, Dec 4, 2026, 11:00 AM): the delivery-day "on the way" page. Switch "deliveryOnTheWayText", Off (today:
 * the on-the-way text, when the Owner set one, has no link).
 * On: when the driver marks a stop Out for Delivery, the Owner's on-the-way template (A46, onTheWayAutoTemplate) is sent
 * as today, and {link} in it becomes a private link to a simple page: the driver is on the way and the expected arrival
 * (the order's delivery time). The link is signed (not guessable) and stops working after delivery or after 18 hours.
 * Order-text consent only, as the template already is (STOP always wins; never on Shabbos or Yom Tov).
 * The page's words are new customer words: DRAFT until Abraham approves them ("deliveryTrackWords"); on the live site
 * the page and the link wait for his words. Live driver location: a separate switch inside ("deliveryTrackLocationOn").
 */
export type TrackWords = { heading: string; onWay: string; eta: string; delivered: string; expired: string; map: string };
export const DRAFT_TRACK_WORDS: TrackWords = {
  heading: "Your Delivery",
  onWay: "Our driver is on the way to you.",
  eta: "Expected arrival: {eta}",
  delivered: "Your rental was delivered. Enjoy your event!",
  expired: "This delivery link is no longer active. For help, please call us at {phone}.",
  map: "See where the driver is",
};
export const TRACK_WORD_NAMES = Object.keys(DRAFT_TRACK_WORDS) as (keyof TrackWords)[];
export const TRACK_HOURS = 18;

type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseTrackWords(text: unknown): Partial<TrackWords> {
  const out: Partial<TrackWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (TRACK_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof TrackWords] = m[2];
  }
  return out;
}
export function checkTrackWords(text: string): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(TRACK_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${TRACK_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 200 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 200 characters.`;
  }
  return null;
}

/** The page's words: null = Off, or (live site) not every line is the Owner's yet. */
export function trackWords(s: Record<string, unknown>, env: Env = process.env): TrackWords | null {
  if (!on(s.deliveryOnTheWayText)) return null;
  const own = parseTrackWords(s.deliveryTrackWords);
  if (env.VERCEL_ENV === "production" && TRACK_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_TRACK_WORDS, ...own };
}
export const trackLocationOn = (s: Record<string, unknown>) => on(s.deliveryTrackLocationOn);

const sign = (id: number, exp: number) => createHmac("sha256", signingSecret()).update(`track:${id}:${exp}`).digest("hex").slice(0, 32);

/** The private page link for one order (signed; stops working after TRACK_HOURS). */
export function trackLink(orderId: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + TRACK_HOURS * 3600;
  return `${config.baseUrl()}/track/${orderId}?e=${exp}&s=${sign(orderId, exp)}`;
}
export function verifyTrack(orderId: number, e: unknown, s: unknown, now = Date.now()): boolean {
  const exp = Number(Array.isArray(e) ? e[0] : e);
  const sig = String(Array.isArray(s) ? s[0] : (s ?? ""));
  if (!Number.isInteger(orderId) || orderId <= 0 || !Number.isInteger(exp) || exp < now / 1000 || !/^[0-9a-f]{32}$/.test(sig)) return false;
  const want = Buffer.from(sign(orderId, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** What the page shows for an order: on the way (with the expected arrival), delivered, or nothing (expired). */
export type TrackState = { kind: "onWay"; eta: string | null } | { kind: "delivered" } | { kind: "expired" };
export function trackState(order: { status: string; deliveryTime?: string | null } | null, outForDelivery: boolean): TrackState {
  if (!order) return { kind: "expired" };
  if (order.status === "DELIVERED" || order.status === "PICKED_UP") return { kind: "delivered" };
  if (order.status === "CANCELLED" || !outForDelivery) return { kind: "expired" };
  const eta = String(order.deliveryTime ?? "").trim();
  return { kind: "onWay", eta: eta || null };
}

/** The on-the-way text's words with {link}: the page link while it may show, else {link} is taken out. */
export function withTrackLink(words: string, link: string | null): string {
  return words.replace(/\{link\}/g, link ?? "").replace(/\s{2,}/g, " ").replace(/[ ,:]+([.!?])/g, "$1").trim();
}
