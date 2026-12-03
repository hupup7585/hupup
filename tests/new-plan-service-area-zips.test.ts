import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DRAFT_ZIP_LABEL, checkZips, isUnsupported, townsShown, zipLine } from "@/lib/decided-alternatives";
import { landingTowns } from "@/lib/seo-landing";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* New plan P1-13 (Website-First p4 E; Dec 3, 2026): ZIP codes and areas never promised. */
describe("service area: not served and ZIP codes", () => {
  it("empty by default: today's towns, no ZIP line", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteAreaUnsupported, d.siteAreaZips]).toEqual(["", ""]);
    expect(townsShown(["Monroe", "Chester"], {})).toEqual(["Monroe", "Chester"]);
    expect(zipLine({}, { VERCEL_ENV: "preview" })).toBeNull();
  });
  it("a place marked not served never shows, never gets a town page", () => {
    const s = { siteAreaUnsupported: "chester" };
    expect(isUnsupported("Chester", s)).toBe(true);
    expect(townsShown(["Monroe", "Chester"], s)).toEqual(["Monroe"]);
    expect(landingTowns({ main: "Kiryas Joel", towns: ["Monroe", "Chester"] }, ["Chester"]).map((t) => t.name)).not.toContain("Chester");
    expect(readFileSync("src/app/areas/[town]/page.tsx", "utf8")).toContain("unsupportedAreas(");
  });
  it("ZIP codes: 5 digits; the draft label on the preview only", () => {
    expect(checkZips("10950, 10918")).toBeNull();
    expect(checkZips("1095")).toMatch(/5-digit/);
    expect(zipLine({ siteAreaZips: "10950\n10918" }, { VERCEL_ENV: "preview" })).toEqual({ label: DRAFT_ZIP_LABEL, zips: ["10950", "10918"] });
    expect(zipLine({ siteAreaZips: "10950" }, { VERCEL_ENV: "production" })).toBeNull();
    expect(zipLine({ siteAreaZips: "10950", siteAreaZipLabel: "We serve ZIP codes" }, { VERCEL_ENV: "production" })?.label).toBe("We serve ZIP codes");
    expect(readFileSync("src/components/site/ServiceAreaC.tsx", "utf8")).toContain("data-area-zips");
  });
});
