import { describe, expect, it } from "vitest";
import { checkPageSeo } from "@/lib/page-seo";

describe("long list A: page titles and descriptions never show Middletown", () => {
  it("refuses Middletown in the page SEO lines, any case", () => {
    expect(checkPageSeo("party-rentals | Party Rentals in Middletown | Bounce houses")).toMatch(/Middletown/);
    expect(checkPageSeo("party-rentals | Party Rentals | Delivery to MIDDLETOWN")).toMatch(/Middletown/);
  });
});
