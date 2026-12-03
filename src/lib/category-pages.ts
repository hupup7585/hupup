import { slugify } from "@/lib/site-defaults";

/**
 * New plan P1-7 (Website-First p3 A-B; Dec 3, 2026): a page per catalog category (/categories/name). Off by default
 * (siteCategoryPagesOn). Only active categories get a page; a hidden category has no page and is not in the sitemap.
 * The page uses words already approved in the catalog: the category's name (the one H1), its icon, picture and
 * description, and its active items in their order (name, picture, the price as the price setting shows it, and a
 * link to the item page while item pages are on). Its own search title and description come from siteCategorySeo
 * (the Owner's words), one per line:
 *     Category name | search title | search description
 * With no line, the title is the category's name and the description its own description.
 */
export type CategoryPage = { id: number; name: string; slug: string; description: string; emoji: string; imageUrl: string | null; sortOrder: number };

const on = (v: unknown) => v === true || v === "true" || v === "on";
export const categoryPagesOn = (s: Record<string, unknown>) => on(s.siteCategoryPagesOn);

/** Active categories, in order, with unique addresses (never Middletown). */
export async function landingCategories(): Promise<CategoryPage[]> {
  const { db, schema } = await import("@/lib/db");
  const { asc, eq } = await import("drizzle-orm");
  const { publicCategoryColumns } = await import("@/lib/public-catalog");
  const rows = await db.select(publicCategoryColumns).from(schema.categories).where(eq(schema.categories.active, true)).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
  const used = new Set<string>();
  return rows
    .filter((r) => !/\bmiddletown\b/i.test(`${r.name} ${r.description ?? ""}`))
    .map((r) => {
      let slug = slugify(r.name) || `category-${r.id}`;
      if (used.has(slug)) slug = `${slug}-${r.id}`;
      used.add(slug);
      return { id: r.id, name: r.name, slug, description: r.description ?? "", emoji: r.emoji ?? "", imageUrl: r.imageUrl ?? null, sortOrder: r.sortOrder };
    });
}

export function checkCategorySeo(v: string): string | null {
  const lines = String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > 50) return "Up to 50 lines.";
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  const seen = new Set<string>();
  for (const l of lines) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length !== 3 || !p[0]) return `"${l.slice(0, 40)}": write category name | search title | search description.`;
    if (seen.has(p[0].toLowerCase())) return `"${p[0]}" is listed twice.`;
    seen.add(p[0].toLowerCase());
    if (!p[1] || p[1].length > 60) return `"${p[0]}": the search title is 1 to 60 characters.`;
    if (!p[2] || p[2].length > 160) return `"${p[0]}": the search description is 1 to 160 characters.`;
  }
  return null;
}

/** The category's search title and description. */
export function categorySeo(s: Record<string, unknown>, c: Pick<CategoryPage, "name" | "description">): { title: string; description: string } {
  for (const l of String(s.siteCategorySeo ?? "").replace(/\r/g, "").split("\n")) {
    const p = l.split("|").map((x) => x.trim());
    if (p.length === 3 && p[0].toLowerCase() === c.name.toLowerCase() && p[1] && p[2]) return { title: p[1], description: p[2] };
  }
  const d = c.description.trim();
  return { title: c.name, description: d.length <= 155 ? d : `${d.slice(0, 152).replace(/\s+\S*$/, "")}...` };
}

/** The addresses for the sitemap (only while switched on). */
export async function categoryPaths(s: Record<string, unknown>): Promise<string[]> {
  if (!categoryPagesOn(s)) return [];
  try {
    return (await landingCategories()).map((c) => `/categories/${c.slug}`);
  } catch {
    return [];
  }
}

/**
 * Where a category link on a town page goes (website audit, Dec 3, 2026): its own page while category pages are on,
 * else its spot in Our Rentals on the home page while that section shows, else nowhere (the link is left out, so it
 * never goes to a section that is hidden). Today: Our Rentals shows, so the links stay as they were (/#slug).
 */
export function categoryHref(cat: { id: number; slug: string }, pages: readonly { id: number; slug: string }[] | null, rentalsOn: boolean): string | null {
  const own = pages?.find((p) => p.id === cat.id);
  if (own) return `/categories/${own.slug}`;
  return rentalsOn ? `/#${cat.slug}` : null;
}
