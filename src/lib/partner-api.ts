import { createHash, timingSafeEqual } from "node:crypto";

/**
 * New plan, document difference 6 (partner access with keys), built as a switch (Abraham, Dec 3, 2026, 1:39 PM).
 * CONFLICT with today: no outside system reads our data. Today stays the default: Off ("siteApiPartnersOn").
 *
 * On: GET /api/v1/availability?item=<item number>&date=<YYYY-MM-DD> answers only "free" or "booked" for one public item
 * on one date (the same guide as the item page's Check a Date box): never a count, a customer, a price or a booking.
 * Each partner sends its own key in the X-Api-Key header; keys are typed in Admin ("siteApiPartners", one
 * "partner name | key" per line, keys 24 to 100 letters, digits, - or _). Deleting a line ends that partner's access.
 * Free: nothing is bought. Read only; nothing is saved. Hourly limit per key ("siteApiPartnerPerHour").
 */
export type Partner = { name: string; key: string };
export const PARTNER_KEY = /^[A-Za-z0-9_-]{24,100}$/;
export const PARTNER_PER_HOUR_DEFAULT = 120;

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parsePartners(text: unknown): Partner[] {
  const out: Partner[] = [];
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*(.+?)\s*\|\s*(\S+)\s*$/.exec(line);
    if (m && PARTNER_KEY.test(m[2])) out.push({ name: m[1], key: m[2] });
  }
  return out;
}

export function checkPartners(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const keys = new Set<string>();
  for (const line of lines) {
    const m = /^\s*(.+?)\s*\|\s*(\S+)\s*$/.exec(line);
    if (!m) return 'Write one partner per line as: partner name | key.';
    if (m[1].length > 60) return `"${m[1].slice(0, 20)}...": keep the partner name to 60 characters.`;
    if (!PARTNER_KEY.test(m[2])) return `"${m[1]}": the key must be 24 to 100 letters, digits, - or _.`;
    if (keys.has(m[2])) return `"${m[1]}": two partners have the same key.`;
    keys.add(m[2]);
  }
  return lines.length > 20 ? "Up to 20 partners." : null;
}

/** The partner a key belongs to, or null (switch Off, no key, or no match). Compared in constant time. */
export function partnerFor(s: Record<string, unknown>, key: string | null | undefined): Partner | null {
  if (!on(s.siteApiPartnersOn) || !key) return null;
  const h = (v: string) => createHash("sha256").update(v).digest();
  const got = h(key);
  let found: Partner | null = null;
  for (const p of parsePartners(s.siteApiPartners)) if (timingSafeEqual(got, h(p.key)) && !found) found = p;
  return found;
}

export function partnerLimitFrom(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.siteApiPartnerPerHour ?? PARTNER_PER_HOUR_DEFAULT));
  return Number.isFinite(n) && n >= 1 && n <= 10000 ? n : PARTNER_PER_HOUR_DEFAULT;
}

const used = new Map<string, { hour: number; n: number }>();
/** Per-key hourly limit (in memory; the key itself is never kept, only a short fingerprint). */
export function partnerAllowed(key: string, limit: number, now = new Date()): boolean {
  const hour = Math.floor(now.getTime() / 3_600_000);
  if (used.size > 1_000) for (const [k, v] of used) if (v.hour !== hour) used.delete(k);
  const id = createHash("sha256").update(`partner:${key}`).digest("hex").slice(0, 24);
  const cur = used.get(id);
  const n = cur && cur.hour === hour ? cur.n : 0;
  if (n >= limit) return false;
  used.set(id, { hour, n: n + 1 });
  return true;
}
