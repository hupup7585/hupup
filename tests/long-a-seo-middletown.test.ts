import { describe, expect, it } from "vitest";
import { SEO_KEYS, checkSeo, seoFor } from "@/lib/site-seo";

/* Website audit (Dec 3, 2026): the main pages' Google title and description never name Middletown. */
describe("search title and description: no Middletown", () => {
  const title = SEO_KEYS.find((k) => k.endsWith("Title"))!;
  const desc = SEO_KEYS.find((k) => k.endsWith("Description"))!;
  it("refused when saved", () => {
    expect(checkSeo(title, "Bounce Houses in Middletown | Hup Up Attractions")).toMatch(/Middletown/);
    expect(checkSeo(desc, "Party rentals delivered to Middletown and the towns around it, with friendly service.")).toMatch(/Middletown/);
  });
  it("an old saved one is not used (the starting words are)", () => {
    const page = seoFor("home" as never, { [title]: "Bounce Houses in Middletown | Hup Up Attractions" });
    expect(page.title).not.toMatch(/middletown/i);
  });
});
