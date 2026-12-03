import { describe, expect, it } from "vitest";
import { checkReviews, reviewsJsonLd, shownReviews, siteReviews } from "@/lib/site-reviews";
import { homeSections } from "@/lib/home-sections";

/* Deep check W-10 (Dec 2, 2026): reviews only from what Abraham pastes in; Off by default; rating data only when shown. */
const TWO = "R. K. | 5 | The castle was clean and the kids loved it. | 2026-11-30 | Google | on\nM. S. | 4 | On time and friendly. | 2026-11-20 | Text | off";

describe("W-10: reviews", () => {
  it("Off (default): no reviews, no rating data", () => {
    expect(shownReviews({ siteReviews: TWO })).toEqual([]);
    expect(reviewsJsonLd([])).toEqual({});
  });
  it("On: only reviews marked on; the rating is their average", () => {
    const rs = shownReviews({ siteReviewsOn: true, siteReviews: TWO });
    expect(rs.map((r) => r.name)).toEqual(["R. K."]);
    const j = reviewsJsonLd(rs) as { aggregateRating: { ratingValue: number; reviewCount: number } };
    expect(j.aggregateRating).toMatchObject({ ratingValue: 5, reviewCount: 1 });
    expect(reviewsJsonLd(siteReviews(TWO))).toMatchObject({ aggregateRating: { ratingValue: 4.5, reviewCount: 2 } });
  });
  it("refuses bad lines in plain words", () => {
    expect(checkReviews("A | 6 | Great fun! | 2026-11-30 | Google | on")).toMatch(/1 to 5/);
    expect(checkReviews("A | 5 | Great fun! | Nov 30 | Google | on")).toMatch(/2026-11-30/);
    expect(checkReviews("A | 5 | Great in Middletown | 2026-11-30 | Google | on")).toMatch(/Middletown/);
    expect(checkReviews(TWO)).toBeNull();
  });
  it("the section has its place in Home page sections; with today's stored list it is added after Why Choose", () => {
    const keys = homeSections("top\nrentals\nwhy\nhow\narea\ncall\nhours\ncontact\nstay").map((s) => s.key);
    expect(keys.indexOf("reviews")).toBe(keys.indexOf("why") + 1);
  });
});
