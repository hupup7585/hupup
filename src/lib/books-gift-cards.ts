import { and, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan item A100 (Complete Rental System, Appendix A p27; approved Dec 3, 2026, 2:52 PM ET): a gift card is not a
 * sale when it is sold; the sales tax is counted when it is used to pay for a rental. Books Options "Gift Cards"
 * (needs the accountant's OK): empty (today) a gift card sold is booked like any money in (in the sales tax report);
 * "atRedemption": money in under the category Gift Card Sale is left out of the sales tax report and shown as gift cards
 * still to be used (money owed to the card holders), and a booking paid with a gift card is taxed like any booking
 * (its own sales tax, as today). Read only: no entry is changed. Ask the accountant first.
 */
export const GIFT_SALE_CATEGORY = "Gift Card Sale";
export const GIFT_METHOD = "gift_card";

export async function giftAtRedemption(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksGiftCards")) === "atRedemption";
}

export const isGiftSale = (e: { category: string | null; kind: string }) => (e.category ?? "").trim().toLowerCase() === GIFT_SALE_CATEGORY.toLowerCase() && ["income", "refund"].includes(e.kind);

/**
 * Gift cards sold, used and still to be used, up to asOf. Books deep audit (Dec 4, 2026): read from the real gift card
 * records (Payments, Gift Cards: each card issued, each use on an order and each put-back, and voided cards), plus any
 * money in typed under the category Gift Card Sale (and money in with the method gift card) for cards sold outside it.
 * A voided card's remaining balance is no longer owed from the day it was voided.
 */
export async function giftCardBalance(asOf: string) {
  const { eq } = await import("drizzle-orm");
  const { endOfDayEastern } = await import("@/lib/staff-access");
  const end = new Date(endOfDayEastern(asOf).getTime() + 999); // the end of the New York day, summer time included
  const cards = (await db.select().from(schema.giftCards)).filter((g) => g.createdAt <= end);
  const uses = (await db.select().from(schema.giftCardUses)).filter((u) => u.createdAt <= end);
  const voidedAt = new Map<string, Date>();
  for (const a of await db.select({ entityId: schema.auditLog.entityId, at: schema.auditLog.createdAt }).from(schema.auditLog).where(eq(schema.auditLog.action, "gift_card.voided"))) if (a.entityId) voidedAt.set(a.entityId, a.at);
  let soldCents = 0;
  let usedCents = 0;
  let voidedCents = 0;
  for (const g of cards) {
    soldCents += g.initialCents;
    const used = uses.filter((u) => u.giftCardId === g.id).reduce((t, u) => t + u.cents, 0);
    usedCents += used;
    const v = voidedAt.get(String(g.id));
    if (g.status !== "active" && v && v <= end) voidedCents += Math.max(0, g.initialCents - used);
  }
  // typed in by hand (not through Payments, Gift Cards)
  const rows = await db
    .select({ kind: schema.bookEntries.kind, category: schema.bookEntries.category, method: schema.bookEntries.method, cents: schema.bookEntries.amountCents })
    .from(schema.bookEntries)
    .where(and(lte(schema.bookEntries.entryDate, asOf), inArray(schema.bookEntries.kind, ["income", "refund"])));
  // Books audit (Dec 4, 2026): Books Options, Gift Cards Sold Counted From ("" = both, today; "payments" = only the cards)
  const paymentsOnly = (await (await import("@/lib/books-options")).booksOptionNow("booksGiftSoldFrom")) === "payments";
  for (const r of rows) {
    const sign = r.kind === "refund" ? -1 : 1;
    if (isGiftSale(r)) soldCents += paymentsOnly ? 0 : sign * r.cents;
    else if (r.method === GIFT_METHOD) usedCents += sign * r.cents;
  }
  return { soldCents, usedCents, voidedCents, outstandingCents: soldCents - usedCents - voidedCents };
}

/**
 * Books audit (Dec 4, 2026), parked with the accountant's question (is a gift card sale typed in as money in AND issued
 * in Payments counted twice?): read only. A card issued in Payments, Gift Cards and money in under Gift Card Sale of the
 * same amount on the same New York day, up to asOf. Both are added into "Sold" today, so each pair may be counted twice.
 * Nothing is changed; the Owner or the accountant decides.
 */
export async function possibleDoubleCounts(asOf: string): Promise<{ code: string; day: string; cents: number; entryId: number }[]> {
  const { localISO } = await import("@/lib/jewish-calendar");
  const cards = (await db.select({ code: schema.giftCards.code, cents: schema.giftCards.initialCents, at: schema.giftCards.createdAt }).from(schema.giftCards)).map((c) => ({ ...c, day: localISO(c.at) })).filter((c) => c.day <= asOf);
  if (!cards.length) return [];
  const typed = (await db.select({ id: schema.bookEntries.id, kind: schema.bookEntries.kind, category: schema.bookEntries.category, day: schema.bookEntries.entryDate, cents: schema.bookEntries.amountCents }).from(schema.bookEntries).where(and(lte(schema.bookEntries.entryDate, asOf), inArray(schema.bookEntries.kind, ["income"])))).filter((e) => isGiftSale(e));
  const used = new Set<number>();
  const out: { code: string; day: string; cents: number; entryId: number }[] = [];
  for (const c of cards) {
    const e = typed.find((x) => !used.has(x.id) && x.day === c.day && x.cents === c.cents);
    if (e) {
      used.add(e.id);
      out.push({ code: c.code, day: c.day, cents: c.cents, entryId: e.id });
    }
  }
  return out;
}

