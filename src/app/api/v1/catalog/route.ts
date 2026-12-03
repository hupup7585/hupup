import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { publicCategoryColumns, publicItemColumns } from "@/lib/public-catalog";
import { priceLine } from "@/lib/price-display";
import { shownOnWebsite } from "@/lib/website-hidden-items";

export const dynamic = "force-dynamic";

/**
 * New plan P1-19 (Website-First p3 rule 9; Customer App spec p2): read-only catalog for the future apps, version 1.
 * Off by default (siteCatalogApiOn): then it answers 404 "not available". On: active categories and items, public
 * columns only (src/lib/public-catalog.ts), never stock, cost, notes or bookings. The price is the same words the
 * website shows (price setting), or null when the website shows no price. Read only: GET only, nothing is saved.
 * Documented in docs/catalog-api-v1.md.
 */
export async function GET() {
  const s = (await getSettings()) as Record<string, unknown>;
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (s.siteCatalogApiOn !== true) return Response.json({ error: "not available" }, { status: 404, headers });
  const shown = (t: string) => !/\bmiddletown\b/i.test(t); // Middletown is served but never shown publicly (as the website pages)
  const cats = (await db.select(publicCategoryColumns).from(schema.categories).where(eq(schema.categories.active, true)).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name))).filter((c) => shown(`${c.name} ${c.description ?? ""}`));
  const ids = new Set(cats.map((c) => c.id));
  const staffOnly = await (await import("@/lib/catalog-more")).staffOnlyIds(s); // new plan A238 (catStaffOnlyOn Off = none)
  const items = (
    await db.select(publicItemColumns).from(schema.products).where(and(eq(schema.products.active, true), isNull(schema.products.trashedAt))).orderBy(asc(schema.products.sortOrder), asc(schema.products.name))
  ).filter((i) => i.categoryId !== null && ids.has(i.categoryId) && !staffOnly.has(i.id) && shown(`${i.name} ${i.description ?? ""}`) && shownOnWebsite(s, i.name)); // A238: both the Staff Only mark (catStaffOnlyOn) and the hidden names list
  return Response.json(
    {
      version: 1,
      categories: cats.map((c) => ({ id: c.id, name: c.name, description: c.description ?? "", emoji: c.emoji ?? "", imageUrl: c.imageUrl ?? null, sortOrder: c.sortOrder })),
      items: items.map((i) => ({ id: i.id, categoryId: i.categoryId, name: i.name, description: i.description ?? "", dimensions: i.dimensions ?? "", imageUrl: i.imageUrl ?? null, sortOrder: i.sortOrder, price: priceLine(s, i.priceCents) })),
    },
    { headers },
  );
}
