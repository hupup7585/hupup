import { db, schema } from "@/lib/db";
import { asc, eq } from "drizzle-orm";
import { categoryProducts } from "@/lib/alternatives";
import { balloonEntry } from "@/lib/ivr/balloon-menu";

/** Hotline item 47: the jumping balloons category's active items (the one with the recorded balloons, as Catalog finds it). */
export async function balloonCategoryProducts(): Promise<{ id: number; name: string }[]> {
  const cats = await db.select({ id: schema.categories.id }).from(schema.categories).where(eq(schema.categories.active, true)).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
  for (const c of cats) {
    const items = await categoryProducts(c.id);
    if (items.some((p) => balloonEntry(p.name))) return items.map((p) => ({ id: p.id, name: p.name }));
  }
  return [];
}

/** 9C item 22: the active categories in menu order (Phone settings, the quantity question). */
export async function activeCategories(): Promise<{ id: number; name: string; ivrDigit: number | null }[]> {
  return db.select({ id: schema.categories.id, name: schema.categories.name, ivrDigit: schema.categories.ivrDigit }).from(schema.categories).where(eq(schema.categories.active, true)).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
}
