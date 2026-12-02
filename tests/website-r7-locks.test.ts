import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WEBSITE_LOCKS } from "@/lib/website-locks";
import { checkSiteWords } from "@/lib/site-words";
import { checkColors } from "@/lib/site-colors";
import { checkHomeSections } from "@/lib/home-sections";

/* Website plan rule R7 (Abraham, Dec 2, 2026): Admin > Website lists what stays fixed, each with the reason. */
describe("Website locks are shown with the reason", () => {
  it("every lock has what and why, in plain sentences", () => {
    expect(WEBSITE_LOCKS.length).toBeGreaterThanOrEqual(6);
    for (const l of WEBSITE_LOCKS) {
      expect(l.what.length).toBeGreaterThan(10);
      expect(l.why).toMatch(/\.$/);
    }
  });

  it("the Admin Website page shows the list", () => {
    const src = readFileSync("src/app/admin/(app)/website/page.tsx", "utf8");
    expect(src).toContain("What Stays Fixed, and Why");
    expect(src).toContain("WEBSITE_LOCKS.map");
  });

  it("the locks it lists are real: Admin refuses them", () => {
    expect(checkSiteWords("siteFooterBlurb" as never, "We serve Middletown too.")).toMatch(/Middletown/);
    expect(checkColors("yellow #ffffff\nsky #ffffff\ndeep #ffffff\ntint #ffffff")).not.toBeNull();
    expect(checkHomeSections("rentals\ntop\nwhy\nhow\narea\ncall\nhours\ncontact\nstay")).not.toBeNull();
    expect(checkHomeSections("top\nrentals\nwhy\nhow\narea\ncall\nhours\nstay\ncontact")).not.toBeNull();
    expect(readFileSync("src/app/text-alerts/page.tsx", "utf8")).toContain("webConsentCopy()");
  });
});
