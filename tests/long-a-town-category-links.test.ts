import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { categoryHref } from "@/lib/category-pages";

/* Website audit (Dec 3, 2026): a town page's category links never go to a hidden section. */
describe("town page category links", () => {
  const cat = { id: 3, slug: "water-slides" };
  it("today (category pages off, Our Rentals shown): the home page spot, as before", () => {
    expect(categoryHref(cat, null, true)).toBe("/#water-slides");
  });
  it("category pages on: the category's own page (by id)", () => {
    expect(categoryHref(cat, [{ id: 2, slug: "water-slides" }, { id: 3, slug: "water-slides-3" }], false)).toBe("/categories/water-slides-3");
  });
  it("Our Rentals hidden and no category pages: the link is left out", () => {
    expect(categoryHref(cat, null, false)).toBeNull();
    expect(categoryHref(cat, [], false)).toBeNull();
  });
  it("the town page uses it and shows no empty list", () => {
    const src = readFileSync("src/app/areas/[town]/page.tsx", "utf8");
    expect(src).toContain("cp.categoryHref(k, pages, c.rentalsOn ?? true)");
    expect(src).toContain("{links.length > 0 && (");
  });
});
