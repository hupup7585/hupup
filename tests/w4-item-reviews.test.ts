import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkReviews, reviewsForItem, shownReviews } from "@/lib/site-reviews";

/* W4 (Abraham, Dec 4, 2026, 11:00 AM): Owner-picked reviews also on the rental item pages. Same switch as the home
   page's reviews (siteReviewsOn, Off); a review shows on an item page only when the Owner names the item. */
const L = "R. K. | 5 | The castle was clean and the kids loved it. | 2026-11-30 | Google | on | Castle Bounce House, water slide\nM. S. | 4 | On time and friendly. | 2026-11-20 | Text | on\nA. B. | 3 | Fine. Good day. | 2026-11-10 | Google | off | Castle Bounce House";

describe("W4 reviews on item pages", () => {
  it("Off by default: nothing anywhere", () => {
    expect(reviewsForItem({ siteReviews: L }, "Castle Bounce House")).toEqual([]);
  });
  it("On: only reviews that are on and name the item (capitals do not matter); others stay home-page only", () => {
    const s = { siteReviewsOn: true, siteReviews: L };
    expect(reviewsForItem(s, "Castle Bounce House").map((r) => r.name)).toEqual(["R. K."]);
    expect(reviewsForItem(s, "Water Slide").map((r) => r.name)).toEqual(["R. K."]);
    expect(reviewsForItem(s, "Paddle Boat")).toEqual([]);
    expect(shownReviews(s).map((r) => r.name)).toEqual(["R. K.", "M. S."]); // the home page as before
  });
  it("the seventh part is optional and checked", () => {
    expect(checkReviews(L)).toBeNull();
    expect(checkReviews("R. K. | 5 | Great day for all. | 2026-11-30 | Google | on | a | b")).toMatch(/Name \| stars/);
    expect(checkReviews(`R. K. | 5 | Great day for all. | 2026-11-30 | Google | on | ${Array.from({ length: 11 }, (_, i) => `Item ${i}`).join(", ")}`)).toMatch(/up to 10/);
  });
  it("the item page shows them under the details, with the section's title", () => {
    const src = readFileSync("src/app/rentals/[item]/page.tsx", "utf8");
    expect(src).toContain("reviewsForItem(s as Record<string, unknown>, item.name)");
    expect(src).toContain("data-item-reviews");
  });
});
