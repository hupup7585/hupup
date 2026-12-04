/**
 * Abraham's ideas list, Website #2, #7 and #15 (Dec 4, 2026, 11:05 AM: "all options possible ... but turn off").
 * Each has its own switch, Off by default. New customer words are DRAFT (previews only until the Owner's own words).
 *  #2 sitePackagesPageOn: /packages: the party packages made in Admin (packagesOn, a package is an item with its own price
 *     and contents) and, with siteBundleBuilderOn, a builder: the visitor ticks items and sees the package price from the
 *     Owner's rules (siteBundleRules, "3 | 10%" or "4 | $25": from 3 items, 10% off). Prices show only while the site
 *     shows prices. Nothing is booked: "Ask for This Package" opens the quote request (#7) with the items ticked, or
 *     the phone number when #7 is Off.
 *  #7 siteQuoteFormOn: /quote: a request for a price for a bigger event (items, guests, budget, date, town). It goes to
 *     Admin > Inquiries like the contact form (same checks, limits and alerts). A lead only: never an order or a hold.
 * #15 siteOrderLookupOn: /order-status: the order number and the phone number on the order show the order's status and
 *     date only (no login, no prices, no address). NEEDS ABRAHAM'S APPROVAL (Part 0: customer access to records), Off.
 *     Up to 10 tries an hour from one place; a wrong pair says the same as an unknown order.
 */
type St = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true" || v === "on";
const live = (env: Env) => env.VERCEL_ENV === "production";
function lines<T extends Record<string, string>>(own: unknown, draft: T, env: Env): T | null {
  const names = Object.keys(draft);
  const o: Record<string, string> = {};
  for (const line of String(own ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && names.includes(m[1])) o[m[1]] = m[2];
  }
  if (live(env) && names.some((k) => !o[k])) return null;
  return { ...draft, ...o } as T;
}
export function checkLines(v: string, names: string[]): string | null {
  for (const line of String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !names.includes(m[1])) return `Write one "name: words" per line. Names: ${names.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 240 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 240 characters.`;
    if (/middletown/i.test(m[2])) return "Middletown is never shown on the website.";
  }
  return null;
}

/* ---------- #2 packages ---------- */
export const DRAFT_PACKAGE_WORDS = { heading: "Party Packages", intro: "Pick a ready package, or build your own and see your package price.", contents: "What Is Included", builder: "Build Your Own Package", pick: "Pick Your Rentals", show: "Show My Package Price", total: "Rentals Total", price: "Your Package Price", save: "You Save", ask: "Ask for This Package", call: "Call Us for a Package Price", note: "Prices are for the rentals only. Delivery and tax are added when you book." };
export const checkPackageWords = (v: string) => checkLines(v, Object.keys(DRAFT_PACKAGE_WORDS));
export const packageWords = (s: St, env: Env = process.env) => (on(s.sitePackagesPageOn) ? lines(s.sitePackageWords, DRAFT_PACKAGE_WORDS, env) : null);
export type BundleRule = { min: number; percent?: number; cents?: number };
export function parseBundleRules(v: unknown): BundleRule[] {
  const out: BundleRule[] = [];
  for (const line of String(v ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*(\d{1,2})\s*\|\s*(?:(\d{1,2}(?:\.\d+)?)\s*%|\$\s*(\d{1,5}(?:\.\d{2})?))\s*$/.exec(line);
    if (!m) continue;
    const min = Number(m[1]);
    if (min < 2 || min > 20) continue;
    if (m[2] !== undefined && Number(m[2]) > 0 && Number(m[2]) <= 50) out.push({ min, percent: Number(m[2]) });
    else if (m[3] !== undefined && Number(m[3]) > 0) out.push({ min, cents: Math.round(Number(m[3]) * 100) });
  }
  return out;
}
export function checkBundleRules(v: string): string | null {
  for (const line of v.replace(/\r/g, "").split("\n").filter((l) => l.trim()))
    if (!parseBundleRules(line).length) return `Write one rule a line: number of items | percent or dollars off (for example: 3 | 10% or 4 | $25; 2 to 20 items, up to 50%). This line is not right: "${line.trim().slice(0, 60)}"`;
  return null;
}
/** The best rule for this many items and total (never below zero). */
export function bundlePrice(totalCents: number, count: number, rules: BundleRule[]): { price: number; off: number } {
  let off = 0;
  for (const r of rules) if (count >= r.min) off = Math.max(off, r.percent ? Math.round((totalCents * r.percent) / 100) : Math.min(totalCents, r.cents ?? 0));
  return { price: totalCents - off, off };
}
export const builderOn = (s: St) => on(s.sitePackagesPageOn) && on(s.siteBundleBuilderOn);

/* ---------- #7 quote request ---------- */
export const DRAFT_QUOTE_WORDS = { heading: "Request a Price", intro: "Planning a bigger event? Tell us what you need, and we will send you a price.", items: "Rentals You Are Interested In", guests: "Number of Guests", budget: "Budget (Optional)", date: "Event Date", town: "Town", name: "Your Name", phone: "Phone Number", email: "Email (Optional)", message: "Anything Else We Should Know", send: "Send My Request", done: "Thank you! We received your request and will get back to you soon.", error: "Please check the form and try again." };
export const checkQuoteWords = (v: string) => checkLines(v, Object.keys(DRAFT_QUOTE_WORDS));
export const quoteWords = (s: St, env: Env = process.env) => (on(s.siteQuoteFormOn) ? lines(s.siteQuoteWords, DRAFT_QUOTE_WORDS, env) : null);
/** The request as the inquiry's words for staff: the items, guests and budget first, then the visitor's message. */
export function quoteMessage(items: string[], guests: string, budget: string, message: string): string {
  const parts = ["Quote request from the website."];
  if (guests.trim()) parts.push(`Guests: ${guests.trim().slice(0, 20)}`);
  if (budget.trim()) parts.push(`Budget: ${budget.trim().slice(0, 40)}`);
  if (message.trim()) parts.push("", message.trim());
  return parts.join("\n").slice(0, 2000);
}

/* ---------- #15 order status ---------- */
/** The status as the customer reads it (never staff-only words). */
export const DRAFT_STATUS_WORDS = { booked: "Booked", onWay: "Out for Delivery", delivered: "Delivered", pickedUp: "Picked Up", cancelled: "Cancelled", waiting: "Waiting for Payment" };
export const DRAFT_LOOKUP_WORDS = { ...DRAFT_STATUS_WORDS, heading: "Check My Order", intro: "Type your order number and the phone number on your order.", number: "Order Number", phone: "Phone Number", button: "Check", notFound: "We could not find an order with that number and phone. Please check them, or call us at {phone}.", tooMany: "Too many tries. Please call us at {phone}.", status: "Status", date: "Event Date" };
export const checkLookupWords = (v: string) => checkLines(v, Object.keys(DRAFT_LOOKUP_WORDS));
export const lookupWords = (s: St, env: Env = process.env) => (on(s.siteOrderLookupOn) ? lines(s.siteOrderLookupWords, DRAFT_LOOKUP_WORDS, env) : null);
export function customerStatus(status: string, outForDelivery: boolean): keyof typeof DRAFT_STATUS_WORDS | null {
  if (status === "CANCELLED") return "cancelled";
  if (status === "PICKED_UP") return "pickedUp";
  if (status === "DELIVERED") return "delivered";
  if (status === "PENDING_PAYMENT") return "waiting";
  if (status === "CONFIRMED" || status === "NEEDS_ATTENTION" || status === "ON_HOLD") return outForDelivery ? "onWay" : "booked";
  return null; // holds and expired holds: not shown
}
const tries = new Map<string, number[]>();
export function lookupAllowed(ip: string | null, now = Date.now(), limit = 10): boolean {
  const k = ip ?? "unknown";
  const t = (tries.get(k) ?? []).filter((x) => now - x < 3600_000);
  if (t.length >= limit) return false;
  tries.set(k, [...t, now]);
  return true;
}
/** The order for a number and a phone, or null (the same answer for a wrong number and a wrong phone). */
export async function lookupOrder(numberText: string, phoneText: string): Promise<{ status: keyof typeof DRAFT_STATUS_WORDS; eventDate: string } | null> {
  const n = Number(String(numberText).replace(/^[A-Z]{0,6}-?/i, "").trim());
  const { toE164 } = await import("@/lib/phone");
  const phone = toE164(phoneText);
  if (!Number.isInteger(n) || n <= 0 || !phone) return null;
  const { orderIdFromNumber } = await import("@/lib/order-number");
  const id = orderIdFromNumber(n);
  if (id <= 0) return null;
  const { getOrderWithItems } = await import("@/lib/services/orders");
  const o = await getOrderWithItems(id);
  if (!o) return null;
  const phones = [o.order.textPhone, o.customer?.phone].map((p) => (p ? toE164(p) : null));
  if (!phones.includes(phone)) return null;
  const { stageOf } = await import("@/lib/delivery-stages");
  const st = customerStatus(String(o.order.status), (await stageOf(id, "delivery")) === "out_for_delivery");
  return st ? { status: st, eventDate: String(o.order.eventDate) } : null;
}
