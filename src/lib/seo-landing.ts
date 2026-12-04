import { slugify } from "@/lib/site-defaults";
import { serviceAreaPlaces } from "@/lib/site-copy";

/**
 * Deep check W-08 (Dec 2, 2026): one page per catalog item (/rentals/name) and one per served town (/areas/name), each
 * with its own title and description from Admin templates (Website: item and town pages). Both Off by default; the
 * words are drafts until Abraham approves them. Middletown is served but never shown on the website (CLAUDE.md): it is
 * never a town page, whatever the town list says.
 */
import { LANDING_DEFAULTS } from "@/lib/seo-landing-defaults";
export { LANDING_DEFAULTS };

const on = (v: unknown) => v === true || v === "true" || v === "on";
export const itemPagesOn = (s: Record<string, unknown>) => on(s.siteItemPagesOn);
export const townPagesOn = (s: Record<string, unknown>) => on(s.siteTownPagesOn);

function tpl(s: Record<string, unknown>, key: keyof typeof LANDING_DEFAULTS): string {
  const v = String(s[key] ?? "").trim();
  return v || LANDING_DEFAULTS[key];
}
export const itemTitle = (s: Record<string, unknown>, item: string) => tpl(s, "siteItemPageTitle").replaceAll("{item}", item);
export const itemDescription = (s: Record<string, unknown>, item: string) => tpl(s, "siteItemPageDescription").replaceAll("{item}", item);
export const townTitle = (s: Record<string, unknown>, town: string) => tpl(s, "siteTownPageTitle").replaceAll("{town}", town);
export const townDescription = (s: Record<string, unknown>, town: string) => tpl(s, "siteTownPageDescription").replaceAll("{town}", town);

/** The check for a template (null = fine): it must name the item or town, plain words, no Middletown. */
export function checkLandingTemplate(v: string, needs: "{item}" | "{town}", max: number): string | null {
  const t = v.trim();
  if (!t) return null; // empty = the starting words
  if (!t.includes(needs)) return `Keep ${needs} in the words: it becomes the ${needs === "{item}" ? "item's" : "town's"} name.`;
  if (t.length > max) return `Keep it to ${max} characters or fewer.`;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  return null;
}

/** The towns that get a page: the main area and the Service Area towns (combined names split), never Middletown. */
export function landingTowns(area: { main: string; towns: string[] }, notServed: readonly string[] = []): { name: string; slug: string }[] {
  const off = new Set(notServed.map((x) => x.trim().toLowerCase())); // new plan P1-13
  const seen = new Set<string>();
  return serviceAreaPlaces({ main: area.main, also: area.towns })
    .filter((n) => n && !/\bmiddletown\b/i.test(n) && !off.has(n.trim().toLowerCase()))
    .map((name) => ({ name, slug: slugify(name) }))
    .filter((t) => t.slug && !seen.has(t.slug) && (seen.add(t.slug), true));
}

export type LandingItem = { id: number; name: string; slug: string; description: string; dimensions: string; priceCents: number; imageUrl: string | null; category: string; categoryId?: number };

/** The catalog items that get a page: active, not in Garbage, in an active category; slugs unique (id added if shared). */
export async function landingItems(): Promise<LandingItem[]> {
  const { db, schema } = await import("@/lib/db");
  const { and, asc, eq, isNull } = await import("drizzle-orm");
  const rows = await db
    .select({ p: schema.products, c: schema.categories })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
    .where(and(eq(schema.products.active, true), isNull(schema.products.trashedAt), eq(schema.categories.active, true)))
    .orderBy(asc(schema.categories.sortOrder), asc(schema.products.sortOrder), asc(schema.products.id));
  const used = new Set<string>();
  const staffOnly = await (await import("@/lib/catalog-more")).hiddenFromWebsite(); // new plan A238 (catStaffOnlyOn Off = none)
  // Coverage A238: items the Owner keeps off the website (after the addresses are made, so other addresses never change)
  const { hiddenItemNames } = await import("@/lib/website-hidden-items");
  const hidden = hiddenItemNames((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  return rows
    .filter((r) => !staffOnly.has(r.p.id))
    .filter((r) => !/\bmiddletown\b/i.test(`${r.p.name} ${r.p.description} ${r.p.dimensions ?? ""} ${r.c.name} ${r.c.description ?? ""}`)) // audit Dec 3: size and category too
    .map((r) => {
      let slug = slugify(r.p.name) || `item-${r.p.id}`;
      if (used.has(slug)) slug = `${slug}-${r.p.id}`;
      used.add(slug);
      return { id: r.p.id, name: r.p.name, slug, description: r.p.description, dimensions: r.p.dimensions, priceCents: r.p.priceCents, imageUrl: r.p.imageUrl, category: r.c.name, categoryId: r.c.id };
    })
    .filter((i) => !hidden.has(i.name.trim().toLowerCase()));
}

/** The addresses for the sitemap (only what is switched on). */
export async function landingPaths(s: Record<string, unknown>): Promise<string[]> {
  const out: string[] = [];
  try {
    if (itemPagesOn(s)) out.push(...(await landingItems()).map((i) => `/rentals/${i.slug}`));
    if (townPagesOn(s)) {
      const { siteWordsFrom } = await import("@/lib/site-words");
      out.push(...landingTowns(siteWordsFrom(s as never).area, (await import("@/lib/decided-alternatives")).unsupportedAreas(s)).map((t) => `/areas/${t.slug}`));
    }
  } catch {
    /* the sitemap still lists the other pages */
  }
  return out;
}
