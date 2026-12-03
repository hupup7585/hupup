import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026) P2-33: use tax on purchases where no sales tax was paid (for example equipment
 * bought online from out of state). Books Options: "Use Tax Categories" (expense categories to check; empty (today):
 * not shown) and "Use Tax Rate" (percent). The Tax tab then lists, for each period, the purchases in those categories
 * with no sales tax entered and the estimated use tax. Read only: nothing is booked, filed or paid; the accountant
 * decides what goes on the return.
 */
export async function useTaxSetup(): Promise<{ categories: string[]; ratePct: number } | null> {
  const { booksOptionNow } = await import("@/lib/books-options");
  const categories = (await booksOptionNow("booksUseTaxCategories")).split(",").map((c) => c.trim()).filter(Boolean);
  const ratePct = Number((await booksOptionNow("booksUseTaxRate")).trim().replace(/%$/, ""));
  if (!categories.length || !(ratePct > 0 && ratePct < 20)) return null;
  return { categories, ratePct };
}

export async function useTaxFor(from: string, to: string) {
  const s = await useTaxSetup();
  if (!s) return null;
  const rows = await db
    .select()
    .from(schema.bookEntries)
    .where(and(eq(schema.bookEntries.kind, "expense"), gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to), inArray(schema.bookEntries.category, s.categories)));
  const corrected = new Set(rows.map((r) => r.correctsId).filter((x): x is number => x != null));
  const list = rows.filter((r) => !r.correctsId && !corrected.has(r.id) && !(r.taxCents > 0)).map((r) => ({ id: r.id, date: r.entryDate, vendor: r.party ?? "", category: r.category ?? "", cents: r.amountCents, useTaxCents: Math.round((r.amountCents * s.ratePct) / 100) }));
  return { ratePct: s.ratePct, rows: list, totalCents: list.reduce((t, r) => t + r.cents, 0), useTaxCents: list.reduce((t, r) => t + r.useTaxCents, 0) };
}
