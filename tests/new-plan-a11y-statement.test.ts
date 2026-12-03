import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DRAFT_A11Y_STATEMENT, a11yStatementPage, checkA11yStatement } from "@/lib/a11y-statement";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";

/* New plan P1-14 (Website-First p5 J; Dec 3, 2026): the accessibility statement. */
describe("accessibility statement", () => {
  it("off by default; the draft on the preview only; the live site needs the Owner's words", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteA11yStatementOn).toBe(false);
    expect(a11yStatementPage({}, { VERCEL_ENV: "preview" })).toBeNull();
    expect(a11yStatementPage({ siteA11yStatementOn: true }, { VERCEL_ENV: "preview" })).toMatchObject({ paragraphs: [DRAFT_A11Y_STATEMENT.text], approved: false });
    expect(a11yStatementPage({ siteA11yStatementOn: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(a11yStatementPage({ siteA11yStatementOn: true, siteA11yStatement: "One.\n\nTwo." }, { VERCEL_ENV: "production" })).toMatchObject({ paragraphs: ["One.", "Two."], approved: true });
  });
  it("checks the words; one H1; its own title; in the sitemap only when approved", () => {
    expect(checkA11yStatement("<b>")).toMatch(/Plain words/);
    expect(checkA11yStatement("Call us.")).toBeNull();
    const src = readFileSync("src/app/accessibility/page.tsx", "utf8");
    expect(src.match(/<h1/g)).toHaveLength(1);
    expect(Object.values(FIXED_PAGE_TITLES)).not.toContain("Accessibility | Hup Up Attractions");
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toContain('a11yStatementPage(s)?.approved ? ["/accessibility"]');
  });
});
