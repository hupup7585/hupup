import { describe, expect, it } from "vitest";
import { categorySlugs, DEFAULT_CATEGORIES, slugify } from "@/lib/site-defaults";

/* Deep check Nov 29 08:58 D26: category anchors on the home page. Before the fix a name with no Latin letters gave an
   empty anchor (href="#"), a category named "Hours" or "Rentals" took that section's id, and two names could share one. */
describe("D26: each category its own anchor", () => {
  it("today's three categories keep their anchors (the /laser-tag style redirects still land)", () => {
    expect(categorySlugs(DEFAULT_CATEGORIES).map((c) => c.slug)).toEqual(DEFAULT_CATEGORIES.map((c) => slugify(c.name)));
    expect(categorySlugs(DEFAULT_CATEGORIES)[1].slug).toBe("laser-tag-and-inflatable-mazes");
  });
  it("no empty anchor, no section id, no two the same", () => {
    const s = categorySlugs([
      { id: 7, name: "באלאנען" },
      { id: 8, name: "Hours" },
      { id: 9, name: "Paddle Boats" },
      { id: 10, name: "Paddle-Boats!" },
    ]).map((c) => c.slug);
    expect(s).toEqual(["category-7", "hours-8", "paddle-boats", "paddle-boats-10"]);
  });
});

describe("V30 (14:58 deep check): the Service Area section's anchor", () => {
  it("a category named 'Service Area' never takes the section's id", () => {
    expect(categorySlugs([{ id: 11, name: "Service Area" }])[0].slug).toBe("service-area-11");
  });
});
