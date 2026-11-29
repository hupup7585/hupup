import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { DEFAULT_CATEGORIES, slugify } from "@/lib/site-defaults";

/* Deep check Nov 29, 2026 05:58 U22: every short address (/jumping-balloons, /paddle-boats, /laser-tag) goes to a section
   id the home page really has (the id is the category name: "Laser Tag and Inflatable Mazes"). */
describe("U22: short addresses land on their section", () => {
  it("each redirect anchor is a category section id or #rentals", async () => {
    const ids = new Set([...DEFAULT_CATEGORIES.map((c) => slugify(c.name)), "rentals"]);
    for (const r of await nextConfig.redirects!()) {
      if (!r.destination.startsWith("/#")) continue;
      expect(ids.has(r.destination.slice(2)), r.source).toBe(true);
    }
  });
});
