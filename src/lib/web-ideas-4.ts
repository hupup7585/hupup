/**
 * Abraham's ideas list, Website #9, #11, #12 and #13 (Dec 4, 2026: "all options possible ... but turn off").
 * Each has its own switch, Off by default; Off is today's behavior. New customer words are DRAFT (previews only); a
 * message to a customer is sent only with the Owner's own words, with consent, never on Shabbos or Yom Tov.
 *  #9 quoteAutoRemindOn: a quote sent from Admin that is still open gets ONE reminder before it ends, sent automatically
 *     (today: the Quote Tools list shows the reminders due and staff send them). It uses the quote's own end date and
 *     "days before" (quoteExpiryDays, quoteReminderDays, already built). By text, email or both (quoteAutoRemindChannel).
 *     Cost: one Twilio text, about 1 cent (2 parts about 2 cents); email free. Website price requests (#7) already alert
 *     staff the moment they come in (the contact form's alerts), so nothing is needed there.
 * #11 siteReferralOn: the price request form (#7) gets a "Referral Code" field. The code is the customer's own code
 *     (R and their number, already sent by the after-sale referral text). A real code is written on the request for
 *     staff with both discounts: the new customer's (siteReferralNewDollars) and the friend's reward
 *     (referralRewardDollars, A538, marked as given on the customer page). A line on the form tells visitors about it.
 *     Staff give the discounts the usual way: nothing is charged or changed by the website.
 * #10 siteCouponFieldOn (needs couponsOn, already built for staff and the phone): the price request form gets a
 *     "Coupon Code" field. The code is checked against the Owner's coupons (dates; conditions are checked when booking)
 *     and the result is written for staff only. Staff apply it on the order the usual way. Free.
 * #12 siteLoyaltyOn: a returning customer (siteLoyaltyMinOrders past rentals or more, matched by phone) is marked on
 *     their price request for staff with the loyalty discount (siteLoyaltyPercent). siteLoyaltyLineOn also shows a
 *     line on the packages and request pages. The points ledger (loyaltyOn, Payments A101) is separate and unchanged.
 * #13 siteWaitlistOn: on a booked day, the item's calendar (#1) and /waitlist let a visitor ask to be told if it
 *     frees up. Saved as staff entries "site_waitlist" (no new table; never deleted, closed after the day). Every 3
 *     hours a freed day is shown to staff on the dashboard (free); with siteWaitlistNotify "customer" or "both" the
 *     visitor also gets the Owner's words (one Twilio text, about 1 cent, or email free). Nothing is held or booked.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkLines } from "@/lib/web-ideas-3";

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
const dollars = (v: unknown, max = 500) => {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 0 && n <= max ? n : 0;
};
const channel = (v: unknown): "text" | "email" | "both" => (["text", "email", "both"].includes(String(v)) ? (String(v) as "text") : "text");
const plain = (v: unknown, n: number) => String(v ?? "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** A customer message's words: the Owner's only (a draft is never sent); {name} {number} {date} {item} {phone}. */
export function checkMessageWords(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (t.length > 320) return "Keep it to 320 characters (two text messages).";
  if (/[<>]/.test(t)) return "Plain words only.";
  if (/middletown/i.test(t)) return "Middletown is never shown to customers.";
  const bad = [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !["name", "number", "date", "item", "phone"].includes(k));
  return bad.length ? `Unknown blank {${bad[0]}}. Use {name}, {number}, {date}, {item} or {phone}.` : null;
}
export function fillMessage(words: string, f: { name?: string; number?: string; date?: string; item?: string; phone: string }): string {
  return words
    .replaceAll("{name}", (f.name ?? "").split(" ")[0] || "there")
    .replaceAll("{number}", f.number ?? "")
    .replaceAll("{date}", f.date ?? "")
    .replaceAll("{item}", f.item ?? "")
    .replaceAll("{phone}", f.phone)
    .trim();
}
/** Text (with transactional consent) and/or email; never on Shabbos or Yom Tov. "text" falls back to email. */
async function tell(to: { phone: string | null; email: string | null }, body: string, subject: string, ch: "text" | "email" | "both", event: string, s: St): Promise<"text" | "email" | "both" | null> {
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(new Date(), s as never).locked) return null;
  const notify = await import("@/lib/notify");
  let texted = false, emailed = false;
  if (ch !== "email" && to.phone) {
    const c = await import("@/lib/sms-consent");
    if (!(await c.orderTextsStopped(db, to.phone)) && (await c.consentState(to.phone)).transactional?.action === "opt_in") {
      const t = await notify.sendSms(to.phone, body, { kind: "transactional", event });
      texted = Boolean(t.sent || t.blocked === "quiet_hours");
    }
  }
  if ((ch !== "text" || !texted) && to.email) emailed = Boolean((await notify.sendEmail(to.email, subject, body)).sent);
  return texted && emailed ? "both" : texted ? "text" : emailed ? "email" : null;
}

/* ---------- #9 quote reminder, sent automatically ---------- */
export function quoteRemindRules(s: St) {
  const words = String(s.quoteAutoRemindWords ?? "").trim();
  return { on: on(s.quoteAutoRemindOn), channel: channel(s.quoteAutoRemindChannel), words: words && !checkMessageWords(words) ? words : null };
}
export type QuoteRemindRun = { skipped?: string; due: number; sent: number };
/** One reminder per open quote, before it ends (Quote Tools' list of reminders due), with the Owner's words. */
export async function runQuoteReminders(): Promise<QuoteRemindRun> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const r = quoteRemindRules(s);
  if (!r.on) return { skipped: "switch off", due: 0, sent: 0 };
  if (!r.words) return { skipped: "no Owner's words yet", due: 0, sent: 0 };
  const Q = await import("@/lib/quote-tools");
  const due = await Q.remindersDue(s as never);
  const { PUBLIC_PHONE_DISPLAY } = await import("@/lib/config");
  const { spokenLongDate } = await import("@/lib/dates");
  let sent = 0;
  for (const { quote, expires } of due) {
    const body = fillMessage(r.words, { name: quote.customerName, number: quote.number ?? String(quote.id), date: spokenLongDate(expires), phone: PUBLIC_PHONE_DISPLAY });
    const how = await tell({ phone: quote.customerPhone, email: quote.customerEmail }, body, "Hup Up Attractions: your quote", r.channel, "quote_reminder", s);
    if (!how) continue;
    sent++;
    // the same record staff make by hand, so it is sent once and the Quote Tools list drops it
    await db.insert(schema.staffEntries).values({ kind: "quote_event", userId: null, data: { quoteId: quote.id, event: "reminder", note: `Sent automatically by ${how}` } });
    await db.insert(schema.auditLog).values({ userId: null, action: "quote.auto_reminder", entityType: "book_invoice", entityId: String(quote.id), after: { by: how } });
  }
  return { due: due.length, sent };
}

/* ---------- #11 referral codes, #12 loyalty discount: words on the request page ---------- */
export const DRAFT_REFER_WORDS = { field: "Referral Code (Optional)", line: "Were you sent by a friend? Type their referral code and you both save on your rental." };
export const DRAFT_COUPON_WORDS = { field: "Coupon Code (Optional)" };
export const checkCouponWords = (v: string) => checkLines(v, Object.keys(DRAFT_COUPON_WORDS));
export const couponWords = (s: St, env: Env = process.env) => (on(s.siteCouponFieldOn) && on(s.couponsOn) ? lines(s.siteCouponWords, DRAFT_COUPON_WORDS, env) : null);
export const DRAFT_LOYAL_WORDS = { line: "Welcome back! Returning customers save {percent}% on their rental." };
export const checkReferWords = (v: string) => checkLines(v, Object.keys(DRAFT_REFER_WORDS));
export const checkLoyalWords = (v: string) => checkLines(v, Object.keys(DRAFT_LOYAL_WORDS));
export const referWords = (s: St, env: Env = process.env) => (on(s.siteReferralOn) ? lines(s.siteReferralWords, DRAFT_REFER_WORDS, env) : null);
export function loyalWords(s: St, env: Env = process.env) {
  if (!on(s.siteLoyaltyOn) || !on(s.siteLoyaltyLineOn) || !loyaltyPercent(s)) return null;
  const w = lines(s.siteLoyaltyWords, DRAFT_LOYAL_WORDS, env);
  return w ? { line: w.line.replaceAll("{percent}", String(loyaltyPercent(s))) } : null;
}
export const referralNewDollars = (s: St) => dollars(s.siteReferralNewDollars);
export const loyaltyPercent = (s: St) => dollars(s.siteLoyaltyPercent, 50);
export const loyaltyMinOrders = (s: St) => Math.max(1, Math.min(20, dollars(s.siteLoyaltyMinOrders, 20) || 2));

/** A referral code ("R12", any case, spaces ignored) to the customer's number, or null. */
export function parseReferral(v: unknown): number | null {
  const m = /^R(\d{1,9})$/.exec(String(v ?? "").replace(/\s+/g, "").toUpperCase());
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}
/** Past rentals of the customer with this phone (picked up or delivered), and their customer number. */
export async function pastRentals(phoneText: string): Promise<{ customerId: number; count: number } | null> {
  const { toE164 } = await import("@/lib/phone");
  const phone = toE164(phoneText);
  if (!phone) return null;
  const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (!c) return null;
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(and(eq(schema.orders.customerId, c.id), inArray(schema.orders.status, ["PICKED_UP", "DELIVERED"] as never)));
  return { customerId: c.id, count: Number(n?.n ?? 0) };
}
/** The lines for staff on a price request: the referral (both discounts) and the loyalty discount. Never shown to the visitor. */
export async function requestNotes(s: St, input: { referral?: string; coupon?: string; phone: string }, today?: string): Promise<string[]> {
  const out: string[] = [];
  if (on(s.siteCouponFieldOn) && on(s.couponsOn) && String(input.coupon ?? "").trim()) {
    const { findCoupon } = await import("@/lib/coupons");
    const f = findCoupon(s, plain(input.coupon, 30), today ?? (await import("@/lib/dates")).todayISO());
    out.push(f.ok ? `Coupon ${f.coupon.code}: ${f.coupon.type === "percent" ? `${f.coupon.value}% off` : `$${f.coupon.value} off`}${f.coupon.rules ? " (its conditions are checked when booking)" : ""}. Apply it on the order.` : `Coupon "${plain(input.coupon, 30)}": ${f.message}`);
  }
  const past = on(s.siteReferralOn) || on(s.siteLoyaltyOn) ? await pastRentals(input.phone).catch(() => null) : null;
  if (on(s.siteReferralOn) && String(input.referral ?? "").trim()) {
    const id = parseReferral(input.referral);
    const [c] = id ? await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, id)).limit(1) : [];
    if (!c) out.push(`Referral code "${plain(input.referral, 20)}": not a customer's code.`);
    else if (past && past.customerId === c.id) out.push(`Referral code R${c.id}: their own code, no referral discount.`);
    else {
      const neu = referralNewDollars(s), reward = dollars(s.referralRewardDollars);
      out.push(`Referral code R${c.id} (referred by ${plain(c.name, 60) || "customer " + c.id}): new customer discount ${neu ? "$" + neu : "not set"}; reward for the friend ${reward ? "$" + reward : "not set"} (mark it on their customer page once booked).`);
      if (past && past.count > 0) out.push("Note: this phone already rented from us before.");
    }
  }
  if (on(s.siteLoyaltyOn) && loyaltyPercent(s) && past && past.count >= loyaltyMinOrders(s)) out.push(`Returning customer: ${past.count} past rentals; loyalty discount ${loyaltyPercent(s)}% applies.`);
  return out;
}

/* ---------- #13 waitlist for booked dates ---------- */
export const DRAFT_WAITLIST_WORDS = { heading: "Join the Waitlist", intro: "This rental is booked on that day. Leave your name and number, and we will let you know if it becomes free.", item: "Rental", date: "Event Date", name: "Your Name", phone: "Phone Number", email: "Email (Optional)", consent: "Text me if it becomes free.", button: "Join the Waitlist", link: "Booked? Join the Waitlist", done: "You are on the waitlist. We will let you know if it becomes free.", free: "Good news! It is free on that day. Please call us to book it.", error: "Please check the form and try again." };
export const checkWaitlistWords = (v: string) => checkLines(v, Object.keys(DRAFT_WAITLIST_WORDS));
export const waitlistWords = (s: St, env: Env = process.env) => (on(s.siteWaitlistOn) ? lines(s.siteWaitlistWords, DRAFT_WAITLIST_WORDS, env) : null);
export const waitlistNotify = (s: St): "staff" | "customer" | "both" => (["staff", "customer", "both"].includes(String(s.siteWaitlistNotify)) ? (String(s.siteWaitlistNotify) as "staff") : "staff");
export class WaitlistError extends Error {}
const joins = new Map<string, number[]>();
export function waitlistAllowed(ip: string | null, now = Date.now(), limit = 5): boolean {
  const k = ip ?? "unknown";
  const t = (joins.get(k) ?? []).filter((x) => now - x < 3600_000);
  if (t.length >= limit) return false;
  joins.set(k, [...t, now]);
  return true;
}
type Check = (productId: number, date: string) => Promise<"free" | "booked">;
const defaultCheck: Check = async (id, d) => (await import("@/lib/availability-info")).availabilityFor(id, d);

/** Join: the item must be booked that day, within a year. One open entry per phone, item and day. */
export async function joinWaitlist(input: { productId: number; date: string; name: string; phone: string; email?: string; consent?: boolean }, check: Check = defaultCheck, today?: string): Promise<{ id: number; again?: true }> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  if (!waitlistWords(s)) throw new WaitlistError("off");
  const { toE164 } = await import("@/lib/phone");
  const { todayISO, addDays: addDaysISO } = await import("@/lib/dates");
  const t = today ?? todayISO();
  const phone = toE164(input.phone);
  const name = plain(input.name, 80);
  const email = plain(input.email, 120);
  if (!phone || !name || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date < t || input.date > addDaysISO(t, 365)) throw new WaitlistError("bad");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new WaitlistError("bad");
  const [p] = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(eq(schema.products.id, input.productId)).limit(1);
  if (!p) throw new WaitlistError("bad");
  if ((await check(p.id, input.date)) !== "booked") throw new WaitlistError("free");
  const open = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "site_waitlist"), eq(schema.staffEntries.status, "open")));
  const same = open.find((e) => e.data.productId === p.id && e.data.date === input.date && e.data.phone === phone);
  if (same) return { id: same.id, again: true };
  const [r] = await db.insert(schema.staffEntries).values({ kind: "site_waitlist", userId: null, data: { productId: p.id, item: p.name, date: input.date, name, phone, email: email || null, consent: input.consent === true, freedAt: null, told: null } }).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: null, action: "waitlist.join", entityType: "staff_entry", entityId: String(r.id), after: { productId: p.id, date: input.date } });
  return { id: r.id };
}
export type WaitlistRun = { skipped?: string; checked: number; freed: number; told: number; closed: number };
/** Every 3 hours: a past day is closed (kept); a freed day is marked for staff and, if chosen, the visitor is told once. */
export async function runWaitlist(check: Check = defaultCheck, today?: string): Promise<WaitlistRun> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  if (!on(s.siteWaitlistOn)) return { skipped: "switch off", checked: 0, freed: 0, told: 0, closed: 0 };
  const { todayISO } = await import("@/lib/dates");
  const t = today ?? todayISO();
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "site_waitlist"), eq(schema.staffEntries.status, "open")));
  const words = String(s.siteWaitlistTextWords ?? "").trim();
  const sendWords = waitlistNotify(s) !== "staff" && words && !checkMessageWords(words) ? words : null;
  const { PUBLIC_PHONE_DISPLAY } = await import("@/lib/config");
  const { spokenLongDate } = await import("@/lib/dates");
  let freed = 0, told = 0, closed = 0;
  for (const e of rows) {
    const d = e.data as { productId: number; item: string; date: string; name: string; phone: string; email: string | null; consent: boolean; freedAt: string | null; told: string | null };
    if (d.date < t) {
      await db.update(schema.staffEntries).set({ status: "closed", decidedAt: new Date() }).where(eq(schema.staffEntries.id, e.id));
      closed++;
      continue;
    }
    let next = d;
    if (!d.freedAt) {
      if ((await check(d.productId, d.date)) !== "free") continue;
      next = { ...d, freedAt: new Date().toISOString() };
      freed++;
    }
    if (sendWords && !next.told && next.consent) {
      const body = fillMessage(sendWords, { name: d.name, item: d.item, date: spokenLongDate(d.date), phone: PUBLIC_PHONE_DISPLAY });
      const how = await tell({ phone: d.phone, email: d.email }, body, "Hup Up Attractions: it is free on your day", "both", "waitlist_free", s);
      if (how) { next = { ...next, told: how }; told++; }
    }
    if (next !== d) await db.update(schema.staffEntries).set({ data: next }).where(eq(schema.staffEntries.id, e.id));
  }
  return { checked: rows.length, freed, told, closed };
}
/** The open waitlist for the dashboard, freed days first. */
export async function openWaitlist() {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "site_waitlist"), eq(schema.staffEntries.status, "open")));
  return rows
    .map((e) => ({ id: e.id, ...(e.data as { productId: number; item: string; date: string; name: string; phone: string; freedAt: string | null; told: string | null }) }))
    .sort((a, b) => Number(Boolean(b.freedAt)) - Number(Boolean(a.freedAt)) || a.date.localeCompare(b.date));
}
