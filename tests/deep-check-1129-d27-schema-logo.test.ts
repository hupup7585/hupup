import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Deep check Nov 29 08:58 D27: the LocalBusiness structured data carries the site logo (it never did: the setting it
   read, site.logoUrl, is never set), from the logo file the site already has. */
describe("D27: LocalBusiness logo", () => {
  it("falls back to /brand/hupup-logo-320.png, which exists", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toMatch(/logo: c\.logoUrl \|\| `\$\{config\.siteUrl\(\)\}\/brand\/hupup-logo-320\.png`/);
    expect(readFileSync("public/brand/hupup-logo-320.png").length).toBeGreaterThan(1000);
  });
});
