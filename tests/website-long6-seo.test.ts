import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Long list item 6 (Abraham, Dec 2, 2026, 8:20 PM ET): SEO on every page. The home page's LocalBusiness data lists the
 * rentals shown in Our Rentals (names and descriptions from the Admin catalog, no prices: the page shows none).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));

import { renderToStaticMarkup } from "react-dom/server";

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("home page structured data", () => {
  it("is one LocalBusiness with the rentals catalog matching Our Rentals, and no prices", async () => {
    const html = renderToStaticMarkup(await (await import("@/app/page")).default());
    const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(m).toBeTruthy();
    const ld = JSON.parse(m![1]);
    expect(ld["@type"]).toBe("LocalBusiness");
    expect(ld.name).toBe("Hup Up Attractions");
    const items = ld.hasOfferCatalog.itemListElement as { itemOffered: { name: string; url: string } }[];
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) {
      expect(html).toContain(`id="${it.itemOffered.url.split("#")[1]}"`); // each one is a section on the page
    }
    expect(JSON.stringify(ld)).not.toMatch(/"price"|Middletown/i);
  });
});
