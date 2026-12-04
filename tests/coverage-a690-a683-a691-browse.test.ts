import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import {
  DRAFT_FILTER_ALL, DRAFT_MEGA_MENU, DRAFT_SOLD_OUT, applyFilter, checkItemFilters, checkShortLabel, checkSoldOutItems,
  isSoldOut, itemFilters, megaMenu, parseItemFilters, soldOut, tagsFor,
} from "@/lib/site-browse";

/* Coverage A690 filters, A683 sold-out overlay, A691 mega menu (Appendix A p46): switches, Off; labels draft. */
const prev = { VERCEL_ENV: "preview" };
const prod = { VERCEL_ENV: "production" };
const items = [{ name: "Toddler Castle" }, { name: "Big Slide" }, { name: "Paddle Boat" }];

describe("A690 filters", () => {
  it("Off by default; the Owner's tags; the show-all label needs his words on the live site", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteItemFiltersOn, d.siteItemFilters, d.siteItemFilterAllLabel]).toEqual([false, "", ""]);
    expect(configDef("siteItemFilterAllLabel")?.wording).toBe(true);
    const s = { siteItemFiltersOn: true, siteItemFilters: "toddler castle | Toddlers, Indoor\nBig Slide | Outdoor, toddlers" };
    expect(itemFilters({ ...s, siteItemFiltersOn: false }, prev)).toBeNull();
    expect(itemFilters(s, prod)).toBeNull();
    const f = itemFilters(s, prev)!;
    expect(f.all).toBe(DRAFT_FILTER_ALL);
    expect(tagsFor(items, f)).toEqual(["Toddlers", "Indoor", "Outdoor"]);
    expect(applyFilter(items, f, "TODDLERS").items.map((i) => i.name)).toEqual(["Toddler Castle", "Big Slide"]);
    expect(applyFilter(items, f, "unknown")).toEqual({ items, tag: null });
    expect(applyFilter(items, null, "Indoor").items).toBe(items);
    expect(itemFilters({ ...s, siteItemFilterAllLabel: "Everything" }, prod)!.all).toBe("Everything");
  });
  it("a pill keeps the visitor's search, sort and view (audit Dec 3)", async () => {
    const { filterHref } = await import("@/lib/site-browse");
    expect(filterHref("")).toBe("?");
    expect(filterHref("Toddlers & Up")).toBe("?f=Toddlers+%26+Up");
    expect(filterHref("Indoor", { q: "castle", sort: "price", view: "list" })).toBe("?f=Indoor&q=castle&sort=price&view=list");
    expect(filterHref("", { q: "", sort: "order", view: "grid" })).toBe("?");
  });
  it("checks the Admin text", () => {
    expect(checkItemFilters("A | b, c\nD|e")).toBeNull();
    expect(checkItemFilters("no tags")).toMatch(/Item name \| Tag/);
    expect(checkItemFilters("A | <b>")).toMatch(/Plain words/);
    expect(parseItemFilters("A |  ").size).toBe(0);
    expect(checkShortLabel("x".repeat(41))).toMatch(/40/);
  });
});

describe("A683 booked up", () => {
  it("a manual list, Off by default, label draft on preview only", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteSoldOutOn).toBe(false);
    const s = { siteSoldOutOn: true, siteSoldOutItems: "Big Slide\n" };
    expect(soldOut({ ...s, siteSoldOutOn: false }, prev)).toBeNull();
    expect(soldOut(s, prod)).toBeNull();
    const so = soldOut(s, prev);
    expect(so?.label).toBe(DRAFT_SOLD_OUT);
    expect([isSoldOut(so, "big slide"), isSoldOut(so, "Paddle Boat"), isSoldOut(null, "Big Slide")]).toEqual([true, false, false]);
    expect(checkSoldOutItems("a|b")).toMatch(/One item/);
    // never reads bookings
    const lib = readFileSync("src/lib/site-browse.ts", "utf8");
    expect(lib).not.toMatch(/@\/lib\/(db|availability|orders)/);
  });
});

describe("A683: the badge shows wherever the item card shows (audit Dec 3)", () => {
  it("category, collection and item pages all use the same list and label", () => {
    for (const f of ["src/app/categories/[category]/page.tsx", "src/app/collections/[slug]/page.tsx", "src/app/rentals/[item]/page.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("data-sold-out");
      expect(src, f).toMatch(/soldOut\(s/);
    }
  });
});

describe("A691 categories menu", () => {
  const cats = [{ name: "Bounce Houses", slug: "bounce-houses" }];
  it("needs its switch and category pages; label draft on preview only", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteMegaMenuOn).toBe(false);
    const s = { siteMegaMenuOn: true, siteCategoryPagesOn: true };
    expect(megaMenu({ ...s, siteCategoryPagesOn: false }, cats, prev)).toBeNull();
    expect(megaMenu(s, [], prev)).toBeNull();
    expect(megaMenu(s, cats, prod)).toBeNull();
    expect(megaMenu(s, cats, prev)).toEqual({ label: DRAFT_MEGA_MENU, links: [["Bounce Houses", "/categories/bounce-houses"]] });
  });
  it("the header shows it on computers and phones only when given", () => {
    const h = readFileSync("src/components/site/SiteHeader.tsx", "utf8");
    expect(h).toContain("data-mega-menu");
    expect(h).toContain("data-mega-menu-mobile");
    expect(h).toContain("megaMenu = null");
  });
});
