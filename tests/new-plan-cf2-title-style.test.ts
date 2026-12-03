import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { brandTitle, titleStyle } from "@/lib/title-style";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("new plan CF-2: how page titles join the page name and the business name (today by default)", () => {
  it("default is today's bar", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteTitleStyle).toBe("bar");
    expect(brandTitle("Bounce Houses", {})).toBe("Bounce Houses | Hup Up Attractions");
    expect(titleStyle({ siteTitleStyle: "nonsense" })).toBe("bar");
  });
  it("comma and name only: no new words, no decorative marks", () => {
    expect(brandTitle("Bounce Houses", { siteTitleStyle: "comma" })).toBe("Bounce Houses, Hup Up Attractions");
    expect(brandTitle("Bounce Houses", { siteTitleStyle: "name" })).toBe("Bounce Houses");
  });
  it("a title that already names the business is used as it is", () => {
    for (const st of ["bar", "comma", "name"]) expect(brandTitle("Bounce Houses at Hup Up Attractions", { siteTitleStyle: st })).toBe("Bounce Houses at Hup Up Attractions");
  });
  it("every page that builds its title uses it", () => {
    for (const f of ["src/app/accessibility/page.tsx", "src/app/rentals/[item]/page.tsx", "src/app/categories/[category]/page.tsx", "src/app/areas/[town]/page.tsx", "src/app/p/[slug]/page.tsx", "src/app/contact/InquiryPage.tsx", "src/app/faq/page.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("brandTitle(");
      expect(src.replace(/"Page Unavailable \| Hup Up Attractions"/g, ""), f).not.toMatch(/\} \| Hup Up Attractions`/);
    }
  });
});
