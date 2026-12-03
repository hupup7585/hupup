import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Deep check W-16 (Dec 2, 2026): page speed and pictures, free only (Vercel's image optimizer has a Hobby limit, so it
 * is not used): a warning in Admin for photos over 1 MB, photos kept by phones for a year (each upload has a new
 * address), and pictures below the top of a page load only when scrolled to.
 */
describe("W-16: images", () => {
  it("a photo over 1 MB is saved with a warning", () => {
    const src = readFileSync("src/app/admin/(app)/catalog/actions.ts", "utf8");
    expect(src).toContain("const PHOTO_WARN_BYTES = 1_048_576;");
    expect(src).toContain("over 1 MB, so it may load slowly on phones");
  });
  it("catalog photos are cached for a year (their address never changes content)", () => {
    const src = readFileSync("src/app/api/catalog-photo/[...key]/route.ts", "utf8");
    expect(src).toContain('"Cache-Control": "public, max-age=31536000, immutable"');
    expect(readFileSync("src/app/admin/(app)/catalog/actions.ts", "utf8")).toContain("${id}-${randomUUID()}");
  });
  it("pictures further down a page load lazily", () => {
    const owner = readFileSync("src/app/p/[slug]/page.tsx", "utf8");
    expect(owner.match(/<img [^>]*loading="lazy"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(readFileSync("next.config.ts", "utf8")).not.toMatch(/remotePatterns/);
  });
});
