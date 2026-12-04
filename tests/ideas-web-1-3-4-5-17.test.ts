import { describe, expect, it, vi } from "vitest";

/* Abraham's ideas list (Dec 4, 2026), Website #1 calendar, #3 compare, #4 will it fit, #5 photos and videos, #17
   product details for Google. Every switch Off; draft words on previews only; the live site needs the Owner's words. */
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as W from "@/lib/web-ideas";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";
import { titleCase } from "@/lib/title-case";

const PREVIEW = { VERCEL_ENV: "preview" };
const LIVE = { VERCEL_ENV: "production" };

describe("ideas list: item page extras", () => {
  it("every switch Off to start", () => {
    for (const k of ["siteItemCalendarOn", "siteCompareOn", "siteSpaceFitOn", "siteItemGalleryOn", "siteItemSchemaOn"]) expect(SETTING_DEFAULTS[k as keyof typeof SETTING_DEFAULTS], k).toBe(false);
    expect(W.calendarWords({}, PREVIEW)).toBeNull();
    expect(W.compareWords({}, PREVIEW)).toBeNull();
    expect(W.spaceWords({}, PREVIEW)).toBeNull();
    expect(W.itemGallery({ siteItemGallery: "Castle | https://x.test/a.jpg" }, "Castle")).toEqual([]);
    expect(W.productSchema({}, { name: "Castle", description: "", imageUrl: null, slug: "castle" }, "$100", 10000, "https://h.test")).toBeNull();
  });

  it("draft words on previews; the live site waits for every line of the Owner's words; labels in Title Case", () => {
    expect(W.calendarWords({ siteItemCalendarOn: true }, PREVIEW)).toEqual(W.DRAFT_CALENDAR_WORDS);
    expect(W.calendarWords({ siteItemCalendarOn: true }, LIVE)).toBeNull();
    expect(W.calendarWords({ siteItemCalendarOn: true, siteItemCalendarWords: "heading: Open Days\nfree: Open\nbooked: Taken\nnote: Call us." }, LIVE)?.heading).toBe("Open Days");
    expect(W.compareWords({ siteCompareOn: true }, LIVE)).toBeNull();
    expect(W.spaceWords({ siteSpaceFitOn: true }, PREVIEW)).toEqual(W.DRAFT_SPACE_WORDS);
    for (const k of ["heading", "pick", "button", "price", "size", "link"] as const) expect(W.DRAFT_COMPARE_WORDS[k]).toBe(titleCase(W.DRAFT_COMPARE_WORDS[k]));
    for (const k of ["heading", "length", "width", "button"] as const) expect(W.DRAFT_SPACE_WORDS[k]).toBe(titleCase(W.DRAFT_SPACE_WORDS[k]));
    for (const v of [...Object.values(W.DRAFT_CALENDAR_WORDS), ...Object.values(W.DRAFT_COMPARE_WORDS), ...Object.values(W.DRAFT_SPACE_WORDS)]) expect(v).not.toMatch(/n't|'re|'ll|Oops|[A-Z]{3,}|Middletown/);
    expect(W.checkCalendarWords("colour: x")).toMatch(/Names/);
  });

  it("#1 calendar: days from today for 1 to 3 months, laid out by week; free or booked from the item check", async () => {
    const days = W.calendarDays(1, new Date("2026-12-04T17:00:00Z"));
    expect(days[0]).toBe("2026-12-04");
    expect(days.at(-1)).toBe("2027-01-03");
    expect(W.calendarDays(3, new Date("2026-12-04T17:00:00Z")).length).toBe(90);
    expect(W.calendarMonths({ siteItemCalendarMonths: "9" })).toBe(1);
    const g = W.monthGrid(days);
    expect(g.map((m) => m.month)).toEqual(["2026-12", "2027-01"]);
    expect(g[0].weeks[0]).toEqual([null, null, null, null, null, "2026-12-04", "2026-12-05"]); // Friday the 4th
    const free = await W.freeDays(7, ["2026-12-06", "2026-12-07"], async (_id, d) => (d === "2026-12-06" ? "free" : "booked"));
    expect([...free]).toEqual([["2026-12-06", "free"], ["2026-12-07", "booked"]]);
  });

  it("#3 compare: only known items, no repeats, up to the most allowed", () => {
    expect(W.comparePicks(["a", "b", "a", "zz", "c", "d", "e"], ["a", "b", "c", "d", "e"], 4)).toEqual(["a", "b", "c", "d"]);
    expect(W.comparePicks("a", ["a"], W.compareMax({ siteCompareMax: "2" }))).toEqual(["a"]);
    expect(W.compareMax({})).toBe(4);
  });

  it("#4 will it fit: sizes, free space on every side, either way round", () => {
    const sizes = W.parseItemSpace("Castle | 15 | 15\nSlide | 30 | 12\nbad line");
    expect(sizes.get("castle")).toEqual({ length: 15, width: 15 });
    expect(W.checkItemSpace("Castle | 15 | 15")).toBeNull();
    expect(W.checkItemSpace("Castle | 15")).toMatch(/Item name \| length \| width/);
    expect(W.fits({ length: 15, width: 15 }, { length: 25, width: 25 }, 5)).toBe(true);
    expect(W.fits({ length: 15, width: 15 }, { length: 24, width: 25 }, 5)).toBe(false);
    expect(W.fits({ length: 30, width: 12 }, { length: 22, width: 40 }, 5)).toBe(true); // turned
    expect(W.clearanceFt({})).toBe(5);
    expect(W.clearanceFt({ siteSpaceClearanceFt: "0" })).toBe(0);
    expect(W.yardOf("40", "30")).toEqual({ length: 40, width: 30 });
    expect(W.yardOf("x", "30")).toBeNull();
  });

  it("#5 photos and videos: https or the photo storage only, up to 12; videos by file type", () => {
    const s = { siteItemGalleryOn: true, siteItemGallery: "Castle | https://x.test/a.jpg, /api/catalog-photo/b.png, https://x.test/c.mp4, javascript:alert(1)" };
    expect(W.itemGallery(s, "castle")).toEqual([{ url: "https://x.test/a.jpg", video: false }, { url: "/api/catalog-photo/b.png", video: false }, { url: "https://x.test/c.mp4", video: true }]);
    expect(W.checkGallery("Castle | http://x.test/a.jpg")).toMatch(/not a photo or video link/);
    expect(W.checkGallery("Castle")).toMatch(/one item a line/);
  });

  it("#17 product details: the price only while prices are shown", () => {
    const item = { name: "Castle", description: "A big castle.", imageUrl: "/api/catalog-photo/c.jpg", slug: "castle" };
    const withPrice = W.productSchema({ siteItemSchemaOn: true }, item, "$150", 15000, "https://h.test")!;
    expect(withPrice).toMatchObject({ "@type": "Product", name: "Castle", image: "https://h.test/api/catalog-photo/c.jpg", offers: { price: "150.00", priceCurrency: "USD" }, brand: { name: "Hup Up Attractions" } });
    expect(W.productSchema({ siteItemSchemaOn: true }, item, null, 15000, "https://h.test")!.offers).toBeUndefined();
  });

  it("the pages: Off shows not found; fixed titles, not indexed, one H1, no uppercase styling", async () => {
    for (const f of ["src/app/compare/page.tsx", "src/app/space-check/page.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/<h1/g), f).toHaveLength(1);
      expect(src, f).toMatch(/index: false/);
      expect(src, f).not.toMatch(/uppercase|Middletown/);
      const title = /title: "([^"]+)"/.exec(src)![1];
      expect(Object.values(FIXED_PAGE_TITLES)).toContain(title);
    }
    expect(readFileSync("src/components/site/ItemIdeas.tsx", "utf8")).not.toMatch(/uppercase/);
    expect(readFileSync("src/app/rentals/[item]/page.tsx", "utf8")).toMatch(/<ItemIdeas d=/);
  });
});
