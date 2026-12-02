import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Website plan item 68 (part 2, Abraham, Dec 2, 2026): the logo and the brand colors, Owner settings previewed first on
 * the Website preview. Today's logo and colors are the start (R5). Locked (R7): a color change that would make words
 * hard to read (under 4.5 to 1) is refused.
 */
import { COLORS_DEFAULT, COLORS_DEFAULT_TEXT, checkColors, checkLogoUrl, colorsCss, readability, siteColors } from "@/lib/site-colors";
import { specFor } from "@/lib/config-registry";
import { PREVIEW_KEYS } from "@/lib/website-preview";
import SiteHeader from "@/components/site/SiteHeader";

describe("brand colors", () => {
  it("start as today's (same as the site's stylesheet); no style is added", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const [n, hex] of Object.entries(COLORS_DEFAULT)) expect(css.toLowerCase()).toContain(`--color-hu-${n}: ${hex}`);
    expect(checkColors(COLORS_DEFAULT_TEXT)).toBeNull();
    expect(colorsCss(siteColors(undefined))).toBe("");
    for (const r of readability(COLORS_DEFAULT)) expect(r.ratio, r.pair).toBeGreaterThanOrEqual(4.5);
  });

  it("a readable change is used on every public page (header style); only the changed colors", () => {
    const c = siteColors("yellow #FFC107");
    expect(c.yellow).toBe("#ffc107");
    expect(colorsCss(c)).toBe(":root{--color-hu-yellow:#ffc107}");
    const html = renderToStaticMarkup(createElement(SiteHeader, { logoUrl: null, phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", colorsCss: colorsCss(c) }));
    expect(html).toContain("--color-hu-yellow:#ffc107");
    for (const f of ["src/app/page.tsx", "src/app/text-alerts/page.tsx", "src/components/site/LegalPage.tsx", "src/app/p/[slug]/page.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("colorsCss={c.colorsCss}");
  });

  it("locked: hard-to-read colors are refused with the reason; bad codes too", () => {
    expect(checkColors("deep #8899AA")).toMatch(/Hard to read/);
    expect(checkColors("sky #3366CC")).toMatch(/Hard to read/);
    expect(checkColors("yellow FFD84D")).toMatch(/for example: yellow #FFD84D/);
    expect(checkColors("pink #FFC0CB")).toMatch(/not one of the colors/);
    expect(siteColors("deep #8899AA")).toEqual(COLORS_DEFAULT); // never used
  });
});

describe("logo", () => {
  it("empty = today's logo; a secure picture link is accepted", () => {
    expect(checkLogoUrl("")).toBeNull();
    expect(checkLogoUrl("https://example.com/logo.png")).toBeNull();
    expect(checkLogoUrl("http://example.com/logo.png")).toMatch(/secure link/);
    expect(checkLogoUrl("https://example.com/page")).toMatch(/\.png/);
  });
});

describe("Admin", () => {
  it("Owner settings (not words) in Website: business details; shown on the Website preview with readability", () => {
    expect(specFor("siteColors")).toMatchObject({ mode: "edit", group: "Website: business details", type: "list" });
    expect(specFor("siteLogoUrl")).toMatchObject({ mode: "edit", group: "Website: business details" });
    expect(specFor("siteColors")!.wording).toBeFalsy();
    for (const k of ["siteColors", "siteLogoUrl", "siteHomeSections", "sitePages"]) expect(PREVIEW_KEYS as readonly string[]).toContain(k);
    expect(readFileSync("src/app/admin/(app)/website/page.tsx", "utf8")).toContain("data-preview-look");
  });
});
