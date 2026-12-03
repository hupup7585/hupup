import { schema } from "@/lib/db";

/**
 * New plan NP-W23 / P1-1 (Website-First p4, Customer App spec p2, Dec 3, 2026): the public catalog guard. Public
 * pages and any future app read catalog items only through these columns: never the count owned, the shared-stock
 * group, the Garbage date, the phone-only words or anything internal. The price is read here but shown only where the
 * Owner's price setting allows it. tests/new-plan-public-catalog.test.ts keeps every public page on this list.
 */
export const PUBLIC_ITEM_KEYS = ["id", "categoryId", "name", "description", "dimensions", "priceCents", "imageUrl", "sortOrder"] as const;
export const PUBLIC_CATEGORY_KEYS = ["id", "name", "description", "emoji", "imageUrl", "sortOrder"] as const;
/** Never public (WF p4: replacement cost, purchase cost, internal notes, supplier data, stock-unit IDs, bookings). */
export const PRIVATE_ITEM_KEYS = ["quantity", "stockGroup", "trashedAt", "spokenDescription", "sizeOrder", "active", "createdAt", "details", "detailsPublic"] as const;

export const publicItemColumns = {
  id: schema.products.id,
  categoryId: schema.products.categoryId,
  name: schema.products.name,
  description: schema.products.description,
  dimensions: schema.products.dimensions,
  priceCents: schema.products.priceCents,
  imageUrl: schema.products.imageUrl,
  sortOrder: schema.products.sortOrder,
};
export const publicCategoryColumns = {
  id: schema.categories.id,
  name: schema.categories.name,
  description: schema.categories.description,
  emoji: schema.categories.emoji,
  imageUrl: schema.categories.imageUrl,
  sortOrder: schema.categories.sortOrder,
};

export type PublicItem = { [K in (typeof PUBLIC_ITEM_KEYS)[number]]: K extends "imageUrl" ? string | null : K extends "id" | "categoryId" | "priceCents" | "sortOrder" ? number : string };

/** Copy only the public keys (for rows read some other way). */
export function toPublicItem(row: Record<string, unknown>): PublicItem {
  const out: Record<string, unknown> = {};
  for (const k of PUBLIC_ITEM_KEYS) out[k] = row[k] ?? (k === "imageUrl" ? null : "");
  return out as PublicItem;
}
