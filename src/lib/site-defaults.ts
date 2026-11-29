/**
 * Website content that needs no database (client-safe): the rental categories shown when the database can't be read,
 * used by getSiteContent's fallback and by the error page's footer.
 */
export const DEFAULT_CATEGORIES = [
  { id: 1, name: "Jumping Balloons", description: "Bring excitement to your event with our jumping balloon rentals. Perfect for parties, celebrations, school events, and special occasions." },
  { id: 2, name: "Laser Tag and Inflatable Mazes", description: "Create an unforgettable experience with our laser tag and inflatable maze attractions. A great addition to events, parties, and group activities." },
  { id: 3, name: "Paddle Boats", description: "Add something special to your event with our paddle boat rentals. An exciting attraction for outdoor events and special occasions." },
];

export function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The home page's own section ids: a category may never take one (its link would jump to that section). */
const PAGE_IDS = new Set(["top", "rentals", "how-it-works", "service-area", "hours", "contact", "stay-informed", "catalog-email", "catalog-phone", "stay-phone"]); // deep check 14:58 V30: service-area (ServiceAreaC sets it as an expression)

/**
 * Deep check Nov 29 08:58 D26: each category's page anchor is its name's slug as before (so today's links and the
 * /laser-tag style redirects keep working), but never empty (a name with no Latin letters), never one of the page's own
 * section ids, and never the same as another category's: then the category number is added ("category-7", "hours-7").
 */
export function categorySlugs<T extends { id: number; name: string }>(cats: T[]): (T & { slug: string })[] {
  const used = new Set<string>();
  return cats.map((c) => {
    const base = slugify(c.name) || "category";
    let slug = base === "category" || PAGE_IDS.has(base) || used.has(base) ? `${base}-${c.id}` : base;
    while (used.has(slug) || PAGE_IDS.has(slug)) slug = `${slug}-${c.id}`;
    used.add(slug);
    return { ...c, slug };
  });
}
