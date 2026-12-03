import { describe, expect, it, vi } from "vitest";

/* Deep check W-06 (Dec 2, 2026): blocks on the Owner's pages; plain paragraphs show exactly as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { checkSitePages, pageDescription, sitePages } from "@/lib/site-pages";
import { checkPageBlocks, faqJsonLd, pageBlocks } from "@/lib/site-page-blocks";
import { saveSetting } from "@/lib/settings";

const PAGE = `party-tips | Party Tips | on | no menu
Planning a backyard party in Kiryas Joel is easy.

## What to Know

- Flat grass works best
- Keep shoes off

[Button: Call to Book | call]

[Picture: https://example.com/castle.jpg | A colorful bounce house on a lawn]

Q: How early should I book?
A: Two weeks ahead is best in summer.`;

describe("W-06: Owner page blocks", () => {
  it("plain paragraphs stay plain paragraphs (today's pages unchanged)", () => {
    expect(pageBlocks("One.\n\nTwo\nlines.")).toEqual([{ kind: "p", text: "One." }, { kind: "p", text: "Two lines." }]);
  });
  it("reads each block; the description uses the plain words only", () => {
    expect(checkSitePages(PAGE)).toBeNull();
    const [p] = sitePages(PAGE);
    expect(p.blocks.map((b) => b.kind)).toEqual(["p", "h2", "list", "button", "picture", "faq"]);
    expect(pageDescription(p)).toBe("Planning a backyard party in Kiryas Joel is easy.");
  });
  it("refuses a picture without words, a question without an answer, and a button to a strange place", () => {
    expect(checkPageBlocks("[Picture: https://example.com/a.jpg | ]")).toMatch(/needs a few words/);
    expect(checkPageBlocks("Q: Open Sundays?")).toMatch(/needs its answer/);
    expect(checkPageBlocks("[Button: Go | javascript:alert(1)]")).toMatch(/goes to call, text/);
    expect(checkPageBlocks("[Picture: http://example.com/a.jpg | A castle]")).toMatch(/https/);
  });
  it("FAQ data for Google is valid FAQPage", () => {
    const j = faqJsonLd(pageBlocks("Q: How early?\nA: Two weeks.")) as { "@type": string; mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(j["@type"]).toBe("FAQPage");
    expect(j.mainEntity[0]).toMatchObject({ name: "How early?", acceptedAnswer: { text: "Two weeks." } });
    expect(faqJsonLd(pageBlocks("Just words."))).toBeNull();
  });
  it("the page: one H1, every picture has alt, FAQ data on the page, headings are H2", async () => {
    await saveSetting("sitePages" as never, PAGE as never);
    const Page = (await import("@/app/p/[slug]/page")).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ slug: "party-tips" }) }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    for (const img of html.match(/<img\b[^>]*>/g) ?? []) expect(img).toMatch(/alt="[^"]+"/);
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain("<h2");
    expect(html).toMatch(/href="tel:\+1\d{10}"/);
    expect(html).not.toContain("data-item-price");
  });
});
