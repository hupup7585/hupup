import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * Website accessibility check (website session, Nov 30, 2026): an automated scan (axe, WCAG 2.1 AA) of every public page
 * at desktop and phone width found three things, now fixed with no change of words:
 *  1. the grey "Message and data rates may apply." line was too faint (3.4:1; needs 4.5:1): one shade darker, still grey;
 *  2. the home page Stay Informed box sat outside every page region: it is now a named region (its own title);
 *  3. the footer column headings skipped a level on the error page (h1 then h3): they are h2, the same look.
 * After the fixes the scan finds nothing on any public page. This test keeps the three fixes in place.
 */
describe("website accessibility fixes", () => {
  it("the grey SMS line is dark enough to read (text-hu-deep/75), in all three places", () => {
    for (const f of ["src/components/TextConsentBoxes.tsx", "src/components/site/StayInformed.tsx", "src/app/text-alerts/SignUpForm.tsx"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).toMatch(/text-hu-deep\/75"[^>]*data-sms-grey-line|text-hu-deep\/75" data-consent-help-line data-sms-grey-line/);
      expect(s, f).not.toContain("text-hu-deep/60");
    }
  });
  it("the Stay Informed box is a named region", () => {
    expect(readFileSync("src/components/site/StayInformed.tsx", "utf8")).toContain('<section id="stay-informed" data-stay-informed aria-label={titleCase(words.title)}');
  });
  it("the footer column headings are level 2 (no skipped level on any page)", () => {
    const f = readFileSync("src/components/site/SiteFooterView.tsx", "utf8");
    expect(f.match(/<h2 className="mb-3 font-display text-lg font-bold">/g)).toHaveLength(3);
    expect(f).not.toContain("<h3");
  });
});
