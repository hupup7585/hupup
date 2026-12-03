/**
 * Coverage A692 (Complete Rental System, Appendix A p46: show or hide item quantity). CONFLICT with WF p4 and the
 * Customer App spec p2 (the website never shows internal counts), so today stays the default: hidden. Built as a
 * switch (Abraham, Dec 3, 2026, 1:39 PM: conflicts as a switch), Off ("siteItemQuantityOn").
 * On: an item page shows how many of that rental the business owns (never how many are free or booked). The label is
 * new customer words: DRAFT until Abraham approves them ("siteItemQuantityWords"); without them it never shows on
 * the live site.
 */
export const DRAFT_QUANTITY_LABEL = "How many we have";
const on = (v: unknown) => v === true || v === "true" || v === "on";

export function checkQuantityLabel(v: string): string | null {
  const t = String(v ?? "").trim();
  return !t || (t.length <= 60 && !/[<>]/.test(t)) ? null : "Plain words, up to 60 characters.";
}

/** The label while the count may show: null = Off, or (live site) the label is not yet the Owner's. */
export function quantityLabel(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): string | null {
  if (!on(s.siteItemQuantityOn)) return null;
  const own = String(s.siteItemQuantityWords ?? "").trim();
  if (env.VERCEL_ENV === "production" && !own) return null;
  return own || DRAFT_QUANTITY_LABEL;
}

/** How many of one item the business owns (never availability); null when unknown. */
export async function ownedCount(productId: number): Promise<number | null> {
  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [p] = await db.select({ n: schema.products.quantity }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
    return p && Number.isInteger(p.n) && p.n > 0 ? p.n : null;
  } catch {
    return null;
  }
}
