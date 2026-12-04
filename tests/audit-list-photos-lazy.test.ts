import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Audit Dec 4: on category and collection pages the first two item photos load at once (they show first) and the
   rest load as the visitor scrolls, so long lists open faster on phones. Same photos and words. */
describe("item list photos", () => {
  for (const f of ["src/app/categories/[category]/page.tsx", "src/app/collections/[slug]/page.tsx"]) {
    it(f, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("{items.map((i, n) => {");
      expect(src).toContain('alt={i.name} loading={n < 2 ? undefined : "lazy"}');
    });
  }
  it("past events: the same rule", () => {
    expect(readFileSync("src/app/past-events/page.tsx", "utf8")).toContain('alt={p.caption} loading={i < 2 ? undefined : "lazy"}');
  });
});
