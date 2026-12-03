import { describe, expect, it } from "vitest";
import { configDef, configDefs, validateConfig, MIDDLETOWN_REFUSED } from "@/lib/config-registry";

/* Website audit (Dec 3, 2026), CLAUDE.md: Middletown is never shown on the public website; every website words setting refuses it. */
describe("website words settings refuse Middletown", () => {
  it("the shown words found without the check before", () => {
    for (const k of ["siteErrorHeadingOwn", "siteErrorTextOwn", "siteAfterHoursLine", "siteAreaZipLabel", "siteReviewsTitle", "siteFormDownLineOwn", "siteCatalogReplyAskedLine", "signupYesPageLine"]) {
      const d = configDef(k);
      if (!d || d.mode !== "edit") continue;
      expect(validateConfig(d, "We deliver to Middletown too.")).toEqual({ ok: false, error: MIDDLETOWN_REFUSED });
    }
  });
  it("every website text setting refuses it, except the ones that are never shown", () => {
    const notShown = new Set(["siteAreaUnsupported", "siteHoursHidden", "siteMediaDetails", "siteLogoUploaded", "siteLogoUrl", "siteSectionBreaks", "siteSchemaPriceRange", "legalPrivacyDate", "legalTermsDate", "legalSmsTermsDate"]);
    for (const d of configDefs()) {
      if (!d.group.startsWith("Website") || d.type !== "text" || d.mode !== "edit" || notShown.has(d.key)) continue;
      if (/middletown/i.test(String(d.default ?? ""))) continue;
      expect(d.rule?.("Middletown"), d.key).toMatch(/Middletown/);
    }
  });
  it("the list of towns not served may still name it (it is never shown)", () => {
    const d = configDef("siteAreaUnsupported")!;
    expect(validateConfig(d, "Middletown")).toMatchObject({ ok: true });
  });
  it("other words are checked as before", () => {
    const d = configDef("siteReviewsTitle")!;
    expect(d.rule?.("What Our Customers Say")).toBeNull();
  });
});
