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

describe("the Website page lists the legal page settings and their drafts", () => {
  it("includes every legal page key and the Terms switch", async () => {
    const { PREVIEW_KEYS } = await import("@/lib/website-preview");
    const { LEGAL_PAGES } = await import("@/lib/legal-pages");
    for (const p of Object.values(LEGAL_PAGES)) {
      expect(PREVIEW_KEYS).toContain(p.textKey);
      expect(PREVIEW_KEYS).toContain(p.dateKey);
    }
    expect(PREVIEW_KEYS).toContain("termsLiveOn");
  });
});

describe("the text message terms page keeps what the texting approval checks", () => {
  it("refuses Owner text without STOP, HELP, rates or frequency; other pages are not affected", async () => {
    const { checkLegalText, legalBlocks } = await import("@/lib/legal-pages");
    const bad = "## About Our Texts\n\nWe send texts about your order.";
    expect(checkLegalText(bad, "smsTerms")).toMatch(/STOP.*HELP.*data rates.*frequency/);
    expect(legalBlocks(bad, "smsTerms")).toBeNull(); // a stored text like this shows today's page instead
    expect(checkLegalText(bad, "terms")).toBeNull();
    expect(checkLegalText(bad, "privacy")).toMatch(/will not be shared.*third parties/);
    expect(checkLegalText("## Texts\n\nText sign-up data and consent will not be shared with any third parties.", "privacy")).toBeNull();
    const ok = "## Texts\n\nMessage frequency varies. Message and data rates may apply. Reply STOP to stop and HELP for help.";
    expect(checkLegalText(ok, "smsTerms")).toBeNull();
    expect(checkLegalText("", "smsTerms")).toBeNull();
    const { configDef } = await import("@/lib/config-registry");
    expect(configDef("legalSmsTermsText")!.rule!(bad as never)).toMatch(/texting approval/);
    expect(configDef("legalTermsText")!.rule!(bad as never)).toBeNull();
  });
});
