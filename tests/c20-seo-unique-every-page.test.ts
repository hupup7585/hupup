import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FIXED_PAGE_TITLES, SEO_PAGES, checkSeo, seoFor, type SeoPage } from "@/lib/site-seo";
import { PAGE_META_DEFAULTS } from "@/lib/page-meta";

/*
 * C20 (deep check Nov 30, 3:00 PM list; CLAUDE.md SEO rule: a unique title and meta description per page). D19 already
 * refuses a clashing title or description when Admin saves one; this checks the pages themselves: every public page
 * (not Admin, not the API) sets its own title, and no two pages share a title or a description. Pages on Admin's search
 * listing are read with today's values (published or starting); the others from their static metadata.
 */
const APP = join(process.cwd(), "src/app");
const BOOK_PATHS = ["book", "booking", "reserve", "order"];
const pageFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    // the Owner's own pages (website plan item 67, /p/name) take their titles from Admin: checked below
    // deep check W-08: item and town pages take their titles from Admin templates (tests/website-w08-landing-pages)
    // long list item 8: /book, /booking, /reserve and /order never show a page of their own (they send the visitor on,
    // or show the not-found page, which has its own title)
    // new plan P1-3/P1-6/P1-11/P1-14 (Dec 3, 2026): /contact, /contact/organizations, /faq and /accessibility take their titles from their
    // Admin words (tests/new-plan-page-titles.test.ts keeps them unique)
    // new plan blog, coverage A194 collections and A693 past events (Dec 3, 2026): titles from Admin words or names
    // (tests/coverage-page-titles-unique.test.ts keeps them apart from every fixed title)
    if (statSync(p).isDirectory()) return n === "admin" || n === "api" || n === "p" || n === "rentals" || n === "areas" || n === "contact" || n === "faq" || n === "accessibility" || n === "categories" || n === "blog" || n === "collections" || n === "past-events" || BOOK_PATHS.includes(n) ? [] : pageFiles(p);
    return n === "page.tsx" || n === "not-found.tsx" ? [p] : [];
  });

type Meta = { file: string; title: string; description: string | null };
function metaOf(file: string, s: Record<string, unknown> = {}): Meta {
  const src = readFileSync(file, "utf8");
  const rel = relative(APP, file);
  const seo = src.match(/seoMetadata\(\s*"(\w+)"/);
  if (seo) {
    expect(Object.keys(SEO_PAGES), `${rel}: unknown search-listing page "${seo[1]}"`).toContain(seo[1]);
    return { file: rel, ...seoFor(seo[1] as SeoPage, s) };
  }
  // WB-43 / WB-44: never-indexed pages whose details come from Admin, starting with today's (src/lib/page-meta.ts)
  const pm = src.match(/pageMeta\("(\w+)"/);
  if (pm) return { file: rel, title: PAGE_META_DEFAULTS[pm[1] as keyof typeof PAGE_META_DEFAULTS].title, description: null };
  const block = src.match(/export const metadata[^=]*=\s*\{([\s\S]*?)\};/);
  expect(block, `${rel}: no title of its own (it would show the home page's)`).toBeTruthy();
  const title = block![1].match(/title:\s*"([^"]+)"/)?.[1];
  expect(title, `${rel}: no title of its own`).toBeTruthy();
  const desc = block![1].match(/description:\s*(null|"([^"]*)")/);
  expect(desc, `${rel}: no description set (it would inherit the home page's)`).toBeTruthy();
  return { file: rel, title: title!, description: desc![1] === "null" ? null : desc![2] };
}

const dupes = (xs: Meta[], k: "title" | "description") => {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const m of xs) {
    const v = m[k];
    if (v == null) continue;
    const key = v.trim().toLowerCase();
    if (seen.has(key)) out.push(`${m.file} and ${seen.get(key)} share the ${k} "${v}"`);
    else seen.set(key, m.file);
  }
  return out;
};

describe("C20: every public page has its own title and description", () => {
  const files = pageFiles(APP);

  it("finds every public page, including the 404 page", () => {
    const rel = files.map((f) => relative(APP, f)).sort();
    for (const p of ["page.tsx", "privacy/page.tsx", "terms/page.tsx", "sms-terms/page.tsx", "text-alerts/page.tsx", "not-found.tsx", "paid/page.tsx"])
      expect(rel).toContain(p);
  });

  it("no two pages share a title or a description (starting values)", () => {
    const metas = files.map((f) => metaOf(f));
    expect(dupes(metas, "title")).toEqual([]);
    expect(dupes(metas, "description")).toEqual([]);
    for (const m of metas) expect(m.title, m.file).toContain("Hup Up Attractions");
  });

  it("every search-listing page is used by exactly one page file", () => {
    const used = files.map((f) => readFileSync(f, "utf8").match(/seoMetadata\(\s*"(\w+)"/)?.[1]).filter(Boolean);
    expect([...used].sort()).toEqual(Object.keys(SEO_PAGES).sort());
  });

  it("the fixed-title list matches the pages that are not on the search listing", () => {
    const fixed = files.filter((f) => !/seoMetadata\(/.test(readFileSync(f, "utf8"))).map((f) => metaOf(f).title);
    expect([...fixed].sort()).toEqual(Object.values(FIXED_PAGE_TITLES).sort());
  });

  it("Admin refuses a search-listing title that is another page's fixed title (before: only the listing pages were compared)", () => {
    expect(checkSeo("seoPrivacyTitle", "Thank You | Hup Up Attractions")).toMatch(/its own title: this is the title of the Thank-you page/);
    expect(checkSeo("seoHomeTitle", "REVIEW AND PAY | Hup Up Attractions")).toMatch(/its own title/);
    expect(checkSeo("seoPrivacyTitle", "Our Privacy Promise | Hup Up Attractions")).toBeNull();
    // and the pages as served with that published title would then share it
    const metas = files.map((f) => metaOf(f, { seoPrivacyTitle: "Thank You | Hup Up Attractions" }));
    expect(dupes(metas, "title")).toEqual([]); // refused by checkSeo, so seoFor keeps the starting title
  });
});

describe("C20 for the Owner's own pages (website plan item 67)", () => {
  it("each takes its own title and description; Admin refuses a title another page has", async () => {
    const src = readFileSync(join(APP, "p/[slug]/page.tsx"), "utf8");
    expect(src).toContain("title: brandTitle(titleCase(p.title), st), description: pageDescription(p)"); // CF-2: the joining mark from Admin (today: " | Hup Up Attractions")
    const { checkSitePages } = await import("@/lib/site-pages");
    expect(checkSitePages("privacy-copy | Privacy Policy | on | no menu\nSome text here.")).toMatch(/its own title/);
    expect(checkSitePages("thanks | Thank You | on | no menu\nSome text here.")).toMatch(/its own title/);
    expect(checkSitePages("a | Party Tips | on | menu\nText one.\n---\nb | Party Tips | off | no menu\nText two.")).toMatch(/its own title/);
  });
  it("the booking addresses never show a page of their own (so they need no title)", () => {
    for (const n of BOOK_PATHS) {
      let src = readFileSync(join(APP, n, "page.tsx"), "utf8");
      if (src.includes('from "../book/page"')) src = readFileSync(join(APP, "book", "page.tsx"), "utf8"); // the same page as /book
      expect(src, n).toContain("notFound();");
      expect(src, n).not.toMatch(/return \(/);
    }
  });
});
