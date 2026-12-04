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
  map: "See Where the Driver Is",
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

/**
 * W1 live location (deliveryTrackLocationOn, Off): the driver's phone shares where it is while a delivery is Out for
 * Delivery (the driver taps Share on the Deliveries screen; the phone asks the driver first). One point is kept at most
 * every 20 seconds; the page shows only a point from the last 15 minutes, and only while the delivery is on the way.
 */
export const LOCATION_EVERY_S = 20;
export const LOCATION_FRESH_MIN = 15;
export function cleanLocation(lat: unknown, lng: unknown, acc: unknown): { lat: number; lng: number; accuracyM: number | null } | null {
  const a = Number(lat), o = Number(lng), r = Number(acc);
  if (!Number.isFinite(a) || !Number.isFinite(o) || a < -90 || a > 90 || o < -180 || o > 180) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(o * 1e6) / 1e6, accuracyM: Number.isFinite(r) && r >= 0 ? Math.min(100_000, Math.round(r)) : null };
}
export async function saveDriverLocation(orderId: number, userId: number | null, lat: unknown, lng: unknown, acc: unknown, s: Record<string, unknown>, now = new Date()): Promise<"saved" | "off" | "not_on_the_way" | "bad" | "too_soon"> {
  if (!trackLocationOn(s) || !trackWords(s)) return "off";
  const p = cleanLocation(lat, lng, acc);
  if (!p || !Number.isInteger(orderId) || orderId <= 0) return "bad";
  const { stageOf } = await import("@/lib/delivery-stages");
  if ((await stageOf(orderId, "delivery")) !== "out_for_delivery") return "not_on_the_way";
  const { db, schema } = await import("@/lib/db");
  const { and, desc, eq, gt } = await import("drizzle-orm");
  const L = schema.driverLocations;
  const [last] = await db.select({ at: L.at }).from(L).where(and(eq(L.orderId, orderId), gt(L.at, new Date(now.getTime() - LOCATION_EVERY_S * 1000)))).orderBy(desc(L.at)).limit(1);
  if (last) return "too_soon";
  await db.insert(L).values({ orderId, userId, ...p, at: now });
  return "saved";
}
export async function lastDriverLocation(orderId: number, now = new Date()): Promise<{ lat: number; lng: number; at: Date } | null> {
  const { db, schema } = await import("@/lib/db");
  const { and, desc, eq, gt } = await import("drizzle-orm");
  const L = schema.driverLocations;
  const [p] = await db.select().from(L).where(and(eq(L.orderId, orderId), gt(L.at, new Date(now.getTime() - LOCATION_FRESH_MIN * 60_000)))).orderBy(desc(L.at)).limit(1);
  return p ? { lat: p.lat, lng: p.lng, at: p.at } : null;
}
/** A free map link (OpenStreetMap; no key, no cost). */
export const mapLink = (p: { lat: number; lng: number }) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=15/${p.lat}/${p.lng}`;
