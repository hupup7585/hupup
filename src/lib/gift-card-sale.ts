import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * W3 (Abraham, Dec 4, 2026, 11:00 AM): gift cards bought on the website. Switch "siteGiftCardsOn", Off (today: gift
 * cards are issued by the Owner in Admin only). Needs Payments' gift cards on too (giftCardsOn). Already built by
 * Payments and reused here as they are (src/lib/gift-cards.ts): issuing a card with a code, balances, partial use,
 * using a card on the pay page (giftCardPayPageOn) and on the order page, the Admin list, and void (Owner only).
 * New here:
 *  - The page /gift-cards: the amounts the Owner sets (siteGiftCardAmounts) and, optionally, an amount the buyer types
 *    (siteGiftCardCustomOn, between the Owner's minimum and maximum). The buyer's name and email or phone, and,
 *    optionally, who it is for and a short message.
 *  - Payment through the Sola card page like any order (invoice GC-<number>). Nothing is charged here. The card is
 *    issued only when Sola's approved notice arrives for exactly that amount (giftCardSaleFromSola, called by the Sola
 *    notice handler, which is Payments'), once per Sola reference.
 *  - The code is sent by email, text or both with the Owner's own words only (siteGiftCardCodeWords; a draft is never
 *    sent). A text goes only to a number with order-text consent; otherwise email.
 *  - Phone (Phone Line): giftCardBalanceForPhone(code), a lookup only.
 *  - Expiry (siteGiftCardExpiryYears): "none" to start (no end date). New York General Business Law 396-i: a gift card
 *    sold in New York may not expire sooner than nine years after it is issued, and no dormancy, inactivity or service
 *    fee may be taken; the end date has to be shown. So a number below 9 is refused here.
 * Build and test with Sola test mode only (the site's Sola page name and keys are the Owner's; tests never reach Sola).
 */
type St = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true";
export const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

export type GiftWords = { heading: string; intro: string; amount: string; other: string; buyer: string; email: string; phone: string; forName: string; message: string; sendBy: string; pay: string; thanks: string; notReady: string };
export const DRAFT_GIFT_WORDS: GiftWords = {
  heading: "Gift Cards",
  intro: "Give the gift of a fun day. Pick an amount, and we will send the gift card code right after you pay.",
  amount: "Amount",
  other: "Another Amount",
  buyer: "Your Name",
  email: "Email",
  phone: "Mobile Number",
  forName: "Recipient's Name (Optional)",
  message: "A Short Message (Optional)",
  sendBy: "Send the Code By",
  pay: "Continue to Secure Payment",
  thanks: "Thank you! As soon as your payment is approved, we will send the gift card code.",
  notReady: "Gift cards cannot be bought online right now. Please call us at {phone}.",
};
export const GIFT_WORD_NAMES = Object.keys(DRAFT_GIFT_WORDS) as (keyof GiftWords)[];
export const DRAFT_GIFT_CODE_WORDS = "Hup Up Attractions: here is your gift card for {amount}. Code: {code}. {message} Use it when you book with us online or by phone at {phone}.";

export function parseAmounts(v: unknown): number[] {
  const out = new Set<number>();
  for (const p of String(v ?? "").split(/[,\s]+/)) {
    const n = Number(p.replace(/^\$/, ""));
    if (Number.isFinite(n) && n >= 5 && n <= 2000 && Math.round(n * 100) % 100 === 0) out.add(Math.round(n * 100));
  }
  return [...out].sort((a, b) => a - b);
}
export function checkAmounts(v: string): string | null {
  if (!v.trim()) return null;
  const parts = v.split(/[,\s]+/).filter(Boolean);
  if (parts.length > 10) return "Up to 10 amounts.";
  if (parseAmounts(v).length !== new Set(parts).size) return "Whole dollars from $5 to $2,000, separated by commas (for example: 25, 50, 100).";
  return null;
}
export const checkExpiryYears = (v: string) => (v.trim() === "none" || (/^\d+$/.test(v.trim()) && Number(v) >= 9 && Number(v) <= 50) ? null : 'Write "none" (no end date) or a number of years from 9 to 50 (New York law: at least 9 years).');
export function checkCodeWords(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (t.length > 480) return "Up to 480 characters.";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (!t.includes("{code}")) return "The words need {code}.";
  if (/\{(?!code\}|amount\}|message\}|phone\}|from\}|expires\})[^}]*\}/.test(t)) return "Only {code}, {amount}, {message}, {from}, {expires} and {phone} can be filled in.";
  return null;
}
export function parseGiftWords(text: unknown): Partial<GiftWords> {
  const out: Partial<GiftWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (GIFT_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof GiftWords] = m[2];
  }
  return out;
}
export function checkGiftWords(text: string): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(GIFT_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${GIFT_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 240 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 240 characters.`;
  }
  return null;
}

const cents = (v: unknown, d: number) => {
  const n = Number(String(v ?? "").replace(/^\$/, ""));
  return Number.isFinite(n) && n >= 5 && n <= 2000 ? Math.round(n * 100) : d;
};
export function giftSaleRules(s: St) {
  const sb = String(s.siteGiftCardSendBy ?? "buyer");
  const exp = String(s.siteGiftCardExpiryYears ?? "none").trim();
  return {
    on: on(s.siteGiftCardsOn) && on(s.giftCardsOn),
    amounts: parseAmounts(s.siteGiftCardAmounts),
    custom: on(s.siteGiftCardCustomOn),
    min: cents(s.siteGiftCardMin, 1000),
    max: cents(s.siteGiftCardMax, 50000),
    /** buyer = the buyer picks email, text or both; email / text / both = always that way */
    sendBy: (["buyer", "email", "text", "both"].includes(sb) ? sb : "buyer") as "buyer" | "email" | "text" | "both",
    forSomeone: on(s.siteGiftCardRecipientOn),
    codeWords: String(s.siteGiftCardCodeWords ?? "").trim() && !checkCodeWords(String(s.siteGiftCardCodeWords)) ? String(s.siteGiftCardCodeWords).trim() : null,
    expiryYears: /^\d+$/.test(exp) && Number(exp) >= 9 ? Number(exp) : null,
  };
}
/** The page's words: null = Off, or (live site) not every line is the Owner's yet, or no amount to sell. */
export function giftWords(s: St, env: Env = process.env): GiftWords | null {
  const r = giftSaleRules(s);
  if (!r.on || (!r.amounts.length && !r.custom)) return null;
  const own = parseGiftWords(s.siteGiftCardWords);
  if (env.VERCEL_ENV === "production" && GIFT_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_GIFT_WORDS, ...own };
}

export class GiftSaleError extends Error {}
const plain = (v: unknown, max: number) => {
  const t = String(v ?? "").trim().slice(0, max);
  if (/[<>]/.test(t)) throw new GiftSaleError("Plain words only, please.");
  return t;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The buyer's form, checked: the amount must be one the Owner set (or, with "another amount" on, within his limits). */
export async function startGiftSale(input: Record<string, unknown>, s: St): Promise<{ id: number; cents: number }> {
  const r = giftSaleRules(s);
  if (!r.on) throw new GiftSaleError("Gift cards are not sold online right now.");
  const pick = String(input.amount ?? "");
  let c = pick === "other" ? Math.round(Number(String(input.other ?? "").replace(/^\$/, "")) * 100) : Number(pick);
  if (pick === "other") {
    if (!r.custom || !Number.isInteger(c) || c < r.min || c > r.max || c % 100 !== 0) throw new GiftSaleError(`Please write whole dollars from ${usd(r.min)} to ${usd(r.max)}.`);
  } else if (!r.amounts.includes(c)) throw new GiftSaleError("Please pick an amount.");
  const buyerName = plain(input.buyerName, 80);
  if (buyerName.length < 2) throw new GiftSaleError("Please write your name.");
  const email = plain(input.email, 120).toLowerCase();
  const { toE164 } = await import("@/lib/phone");
  const phone = String(input.phone ?? "").trim() ? toE164(String(input.phone)) : null;
  if (email && !EMAIL.test(email)) throw new GiftSaleError("Please check the email address.");
  if (String(input.phone ?? "").trim() && !phone) throw new GiftSaleError("Please check the mobile number.");
  const sendBy = r.sendBy === "buyer" ? (["email", "text", "both"].includes(String(input.sendBy)) ? String(input.sendBy) : "email") : r.sendBy;
  if (sendBy !== "text" && !email) throw new GiftSaleError("Please write the email address for the code.");
  if (sendBy !== "email" && !phone) throw new GiftSaleError("Please write the mobile number for the code.");
  const [row] = await db
    .insert(schema.giftCardSales)
    .values({ cents: c, buyerName, buyerEmail: email || null, buyerPhone: phone, toName: r.forSomeone ? plain(input.toName, 80) || null : null, message: r.forSomeone ? plain(input.message, 200) || null : null, sendBy })
    .returning({ id: schema.giftCardSales.id });
  return { id: row.id, cents: c };
}

export const giftInvoice = (id: number) => `GC-${id}`;
export const saleIdFromInvoice = (inv: string | null | undefined) => {
  const m = /^GC-(\d{1,9})$/i.exec(String(inv ?? "").trim());
  return m ? Number(m[1]) : null;
};

/** The Sola card page for a sale; null when online payment is not ready (never a fake link; never on a preview that moves no money). */
export async function giftPayLink(sale: { id: number; cents: number; buyerName: string; buyerEmail: string | null; buyerPhone: string | null }, env: Env = process.env): Promise<string | null> {
  const { onlinePaymentReady } = await import("@/lib/sola");
  const site = env.SOLA_PAYMENTSITE_NAME;
  if (!onlinePaymentReady(env) || !site) return null;
  const { config } = await import("@/lib/config");
  const p = new URLSearchParams({ xAmount: (sale.cents / 100).toFixed(2), xInvoice: giftInvoice(sale.id), xDescription: `Gift card ${usd(sale.cents)}` });
  if (sale.buyerName) p.set("xName", sale.buyerName);
  if (sale.buyerEmail) p.set("xEmail", sale.buyerEmail);
  if (sale.buyerPhone) p.set("xBillPhone", sale.buyerPhone);
  p.set("xRedirectURL", `${config.siteUrl()}/gift-cards?thanks=1`);
  return `https://secure.cardknox.com/${encodeURIComponent(site)}?${p.toString()}`;
}

/**
 * Called by the Sola notice handler (Payments) for an approved GC- invoice. Issues the card once per Sola reference,
 * only for exactly the sale's amount, and sends the code. Returns what happened (nothing is charged or refunded here).
 */
export async function giftCardSaleFromSola(fields: Record<string, string>): Promise<"not_gift" | "ignored" | "issued" | "already" | "wrong_amount" | "waiting"> {
  const S = await import("@/lib/sola");
  const id = saleIdFromInvoice(S.field(fields, "xInvoice"));
  if (!id) return "not_gift";
  if (!S.isSaleCommand(S.field(fields, "xCommand") ?? "cc:sale") || S.paymentResultOf(fields) !== "approved") return "ignored";
  const ref = String(S.field(fields, "xRefNum") ?? "").trim();
  const paid = Math.round(Number(S.field(fields, "xAuthAmount") ?? S.field(fields, "xAmount") ?? 0) * 100);
  const [sale] = await db.select().from(schema.giftCardSales).where(eq(schema.giftCardSales.id, id)).limit(1);
  if (!sale || !ref) return "ignored";
  if (sale.status !== "waiting") return "already";
  if (paid !== sale.cents) {
    await db.insert(schema.auditLog).values({ userId: null, action: "gift_card_sale.wrong_amount", entityType: "gift_card_sale", entityId: String(id), after: { ref, paid, expected: sale.cents } });
    return "wrong_amount";
  }
  const got = await db.update(schema.giftCardSales).set({ status: "paid", solaRef: ref, paidAt: new Date() }).where(and(eq(schema.giftCardSales.id, id), eq(schema.giftCardSales.status, "waiting"))).returning({ id: schema.giftCardSales.id }).catch(() => []);
  if (!got.length) return "already";
  await db.insert(schema.auditLog).values({ userId: null, action: "gift_card_sale.paid", entityType: "gift_card_sale", entityId: String(id), after: { ref, cents: paid } });
  return (await issuePaidSales()).issued > 0 ? "issued" : "waiting";
}

/** Issue the card for every paid sale not issued yet (also run by the 3-hourly job, so a refused try is tried again). */
export async function issuePaidSales(): Promise<{ issued: number; sent: number }> {
  const G = await import("@/lib/gift-cards");
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const r = giftSaleRules(s);
  const rows = await db.select().from(schema.giftCardSales).where(and(eq(schema.giftCardSales.status, "paid"), isNull(schema.giftCardSales.giftCardId)));
  let issued = 0, sent = 0;
  for (const sale of rows) {
    // Payments e36bb8e2: the same Sola reference returns the same card (resent notices and retries never make a second
    // card). Passed in a way that typechecks before and after that change reaches the live branch.
    const giftInput = { cents: sale.cents, note: `Website sale ${giftInvoice(sale.id)} (Sola ${sale.solaRef})`, solaRef: sale.solaRef };
    const res = await G.issueGiftCard(giftInput as Parameters<typeof G.issueGiftCard>[0], { userId: null, name: "Website" });
    if (!res.ok || !res.code) continue; // tried again by the next run (Payments' 15-second double-click guard)
    const [card] = await db.select({ id: schema.giftCards.id, at: schema.giftCards.createdAt }).from(schema.giftCards).where(eq(schema.giftCards.code, res.code)).limit(1);
    await db.update(schema.giftCardSales).set({ status: "issued", giftCardId: card.id }).where(eq(schema.giftCardSales.id, sale.id));
    issued++;
    if (r.codeWords && (await sendCode(sale, res.code, card.at, r, s))) sent++;
  }
  // sales issued while the Owner's words were not saved yet: sent once they are
  if (r.codeWords) {
    const unsent = await db.select().from(schema.giftCardSales).where(and(eq(schema.giftCardSales.status, "issued"), isNull(schema.giftCardSales.sentAt), lt(schema.giftCardSales.createdAt, new Date(Date.now() + 1000))));
    for (const sale of unsent) {
      const [card] = await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, sale.giftCardId!)).limit(1);
      if (card && (await sendCode(sale, card.code, card.createdAt, r, s))) sent++;
    }
  }
  return { issued, sent };
}

export function codeMessage(words: string, sale: { cents: number; buyerName: string; message: string | null }, code: string, issuedAt: Date, expiryYears: number | null, phone: string): string {
  const exp = expiryYears ? new Date(issuedAt.getTime()) : null;
  if (exp) exp.setFullYear(exp.getFullYear() + expiryYears!);
  return words
    .replace(/\{code\}/g, code)
    .replace(/\{amount\}/g, usd(sale.cents))
    .replace(/\{message\}/g, sale.message ? `"${sale.message}"` : "")
    .replace(/\{from\}/g, sale.buyerName)
    .replace(/\{expires\}/g, exp ? exp.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" }) : "")
    .replace(/\{phone\}/g, phone)
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.!?,])/g, "$1")
    .trim();
}

async function sendCode(sale: typeof schema.giftCardSales.$inferSelect, code: string, issuedAt: Date, r: ReturnType<typeof giftSaleRules>, s: St): Promise<boolean> {
  const { PUBLIC_PHONE_DISPLAY } = await import("@/lib/config");
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(new Date(), s as never).locked) return false; // never on Shabbos or Yom Tov: the next run sends it
  const body = codeMessage(r.codeWords!, sale, code, issuedAt, r.expiryYears, PUBLIC_PHONE_DISPLAY);
  const notify = await import("@/lib/notify");
  let ok = false;
  if (sale.sendBy !== "email" && sale.buyerPhone) {
    const c = await import("@/lib/sms-consent");
    const consent = !(await c.orderTextsStopped(db, sale.buyerPhone)) && (await c.consentState(sale.buyerPhone)).transactional?.action === "opt_in";
    if (consent) {
      const t = await notify.sendSms(sale.buyerPhone, body, { kind: "transactional", event: "gift_card_code" });
      ok = Boolean(t.sent || t.blocked === "quiet_hours");
    }
  }
  if ((sale.sendBy !== "text" || !ok) && sale.buyerEmail) ok = Boolean((await notify.sendEmail(sale.buyerEmail, "Hup Up Attractions: your gift card", body)).sent) || ok;
  if (ok) {
    await db.update(schema.giftCardSales).set({ sentAt: new Date() }).where(eq(schema.giftCardSales.id, sale.id));
    await db.insert(schema.auditLog).values({ userId: null, action: "gift_card_sale.code_sent", entityType: "gift_card_sale", entityId: String(sale.id), after: { by: sale.sendBy } });
  }
  return ok;
}

/** Phone Line: the balance of a code, for the phone menu (a lookup only; nothing is used or changed). */
export async function giftCardBalanceForPhone(code: string, s: St): Promise<{ cents: number } | null> {
  const G = await import("@/lib/gift-cards");
  if (!G.giftCardsOn(s)) return null;
  const g = (await G.lookupGiftCard(code))?.card;
  if (!g || g.status !== "active") return null;
  return { cents: g.balanceCents };
}

/** Admin: the website sales (newest first), for the Owner. */
export const listGiftSales = (limit = 50) => db.select().from(schema.giftCardSales).orderBy(sql`id DESC`).limit(limit);
