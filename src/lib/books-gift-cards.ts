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

/** Gift cards sold, gift card money used to pay (method gift card) and what is still to be used, up to asOf. */
export async function giftCardBalance(asOf: string) {
  const rows = await db
    .select({ kind: schema.bookEntries.kind, category: schema.bookEntries.category, method: schema.bookEntries.method, cents: schema.bookEntries.amountCents })
    .from(schema.bookEntries)
    .where(and(lte(schema.bookEntries.entryDate, asOf), inArray(schema.bookEntries.kind, ["income", "refund"])));
  let soldCents = 0;
  let usedCents = 0;
  for (const r of rows) {
    const sign = r.kind === "refund" ? -1 : 1;
    if (isGiftSale(r)) soldCents += sign * r.cents;
    else if (r.method === GIFT_METHOD) usedCents += sign * r.cents;
  }
  return { soldCents, usedCents, outstandingCents: soldCents - usedCents };
}

