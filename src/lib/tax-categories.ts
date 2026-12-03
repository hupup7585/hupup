/**
 * New plan WF-34 (Main's plan, Website-First p7 §6 and CR p9, Dec 3, 2026; Abraham's rules Dec 3, 2026, 1:39 PM ET):
 * tax categories on catalog items. Off by default (taxCategoriesOn): then every item is taxed as today (only the
 * Owner's Books B4 list of untaxed items, untaxedItems, is left out of the tax, as before).
 *
 * With the switch on, each catalog item can have a tax category (Catalog > Edit item > Tax Category, staff only),
 * stored in the item's staff-only details (products.details, migration 0160) under TAX_CATEGORY_KEY, so no new column
 * is needed. The categories are the Owner's list (taxCategoryList), one per line, "Name: taxed" or "Name: not taxed";
 * the default list is "Taxable: taxed" and "Non-Taxable: not taxed", and more can be added (extensible). An item with
 * no category, or with a category no longer on the list, is taxed (a tax-free sale is never guessed).
 *
 * The untaxed part goes through the same path as Books B4 (untaxedCents in y-options.ts and orderUntaxedCents in
 * orders.ts), so the phone, the website, New Booking, in-person sales and saved orders all leave it out the same way.
 */

export const TAX_CATEGORY_KEY = "_taxCategory";
export const DEFAULT_TAX_CATEGORY_LIST = "Taxable: taxed\nNon-Taxable: not taxed";

const yes = (v: unknown) => v === true || v === "true" || v === "on" || v === 1 || v === "1";
/** The switch (Off = today). */
export const taxCategoriesOn = (s: Record<string, unknown> | null | undefined): boolean => yes(s?.taxCategoriesOn);

const norm = (x: unknown) => String(x ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export type TaxCategory = { name: string; taxed: boolean };

/** The Owner's categories (a blank list = the default two). */
export function parseTaxCategories(raw: unknown): TaxCategory[] {
  const text = String(raw ?? "").trim() || DEFAULT_TAX_CATEGORY_LIST;
  const out: TaxCategory[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const m = /^\s*([^:]+?)\s*:\s*(taxed|not taxed)\s*$/i.exec(line);
    if (m && !out.some((c) => norm(c.name) === norm(m[1]))) out.push({ name: m[1], taxed: m[2].toLowerCase() === "taxed" });
  }
  return out;
}

/** The check for the Owner's list on All Settings. */
export function taxCategoryListProblem(v: string): string | null {
  const text = String(v ?? "");
  if (text.length > 2000) return "Up to 2000 characters.";
  if (/[<>]/.test(text)) return "Plain words only: no < or > signs.";
  for (const line of text.replace(/\r/g, "").split("\n").filter((l) => l.trim()))
    if (!/^\s*[^:]+?\s*:\s*(taxed|not taxed)\s*$/i.test(line)) return `"${line.trim().slice(0, 40)}": write each line as the category name, a colon, then taxed or not taxed (for example Non-Taxable: not taxed).`;
  return null;
}

/** The names (lowercase) of the categories that are not taxed. Empty while the switch is off. */
export function untaxedCategoryNames(s: Record<string, unknown> | null | undefined): Set<string> {
  if (!taxCategoriesOn(s)) return new Set();
  return new Set(parseTaxCategories(s?.taxCategoryList).filter((c) => !c.taxed).map((c) => norm(c.name)));
}

/** An item's tax category from its details (null = none). */
export function itemTaxCategory(details: unknown): string | null {
  const d = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  const v = String(d[TAX_CATEGORY_KEY] ?? "").trim();
  return v || null;
}

/** Whether a line with this category is left out of the tax (switch on and a "not taxed" category on the list). */
export function categoryUntaxed(category: string | null | undefined, s: Record<string, unknown> | null | undefined): boolean {
  if (!category) return false;
  return untaxedCategoryNames(s).has(norm(category));
}

/** Untaxed items in use: the Books B4 list has items, or tax categories are on. */
export function untaxedActive(s: Record<string, unknown> | null | undefined): boolean {
  return Boolean(String(s?.untaxedItems ?? "").trim()) || taxCategoriesOn(s);
}

/**
 * The taxable and non-taxable parts of an order's rentals and delivery, for the totals (WF-34 acceptance: "the totals
 * show taxable and non-taxable amounts"). Services carry their own tax and are left out here.
 */
export function taxSplit(o: { subtotalCents: number; deliveryFeeCents: number; untaxedCents: number; deliveryTaxed: boolean; taxExempt?: boolean }): { taxableCents: number; nonTaxableCents: number } {
  const whole = o.subtotalCents + o.deliveryFeeCents;
  if (o.taxExempt) return { taxableCents: 0, nonTaxableCents: whole };
  const non = Math.min(whole, Math.max(0, o.untaxedCents) + (o.deliveryTaxed ? 0 : o.deliveryFeeCents));
  return { taxableCents: whole - non, nonTaxableCents: non };
}

/** The new details of an item with this category picked (blank, or a name not on the list = no category). */
export function withTaxCategory(details: unknown, picked: string, s: Record<string, unknown> | null | undefined): Record<string, string> {
  const d = { ...((details && typeof details === "object" ? details : {}) as Record<string, string>) };
  const cat = parseTaxCategories(s?.taxCategoryList).find((c) => norm(c.name) === norm(picked));
  if (!cat) delete d[TAX_CATEGORY_KEY];
  else d[TAX_CATEGORY_KEY] = cat.name;
  return d;
}
