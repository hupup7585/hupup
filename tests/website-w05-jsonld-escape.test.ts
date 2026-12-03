import { describe, expect, it } from "vitest";
import { jsonLdHtml } from "@/lib/json-ld";

/* Deep check W-05 (Dec 2, 2026): Admin words in the home page's structured data can never end the script tag. */
describe("structured data is safe in a script tag", () => {
  it("escapes < > & and line separators, and reads back to the same values", () => {
    const data = { name: "Hup Up Attractions", description: "Fun </script><script>alert(1)</script> & more\u2028" };
    const out = jsonLdHtml(data);
    expect(out).not.toMatch(/<|>/);
    expect(JSON.parse(out)).toEqual(data);
  });
  it("today's data is unchanged when read", () => {
    const d = { "@context": "https://schema.org", "@type": "LocalBusiness", name: "Hup Up Attractions" };
    expect(JSON.parse(jsonLdHtml(d))).toEqual(d);
  });
});

describe("Google business details from Admin (W-05)", () => {
  it("defaults reproduce today's data; optional fields are left out", async () => {
    const { schemaParts, SCHEMA_DESCRIPTION_DEFAULT } = await import("@/lib/site-schema");
    const p = schemaParts({}, { latitude: 41.34, longitude: -74.17 });
    expect(p).toEqual({ description: SCHEMA_DESCRIPTION_DEFAULT, town: "Kiryas Joel" });
  });
  it("published values show; bad values fall back; Middletown refused", async () => {
    const { schemaParts, checkSchemaTown, checkPriceRange, checkProfileLinks } = await import("@/lib/site-schema");
    const p = schemaParts({ siteSchemaPriceRange: "$$", siteSchemaProfileLinks: "https://g.page/x\nhttps://yelp.com/biz/y", siteSchemaMapPinOn: true, siteSchemaTown: "Monroe" }, { latitude: 41.34, longitude: -74.17 });
    expect(p).toMatchObject({ town: "Monroe", priceRange: "$$", sameAs: ["https://g.page/x", "https://yelp.com/biz/y"], geo: { latitude: 41.34, longitude: -74.17 } });
    expect(checkSchemaTown("Middletown")).toMatch(/Middletown/);
    expect(checkPriceRange("cheap")).not.toBeNull();
    expect(checkPriceRange("$150 - $600")).toBeNull();
    expect(checkProfileLinks("http://x.com")).not.toBeNull();
    expect(schemaParts({ siteSchemaTown: "Middletown" }, { latitude: 0, longitude: 0 }).town).toBe("Kiryas Joel");
  });
  it("is in Admin with explanations and defaults", async () => {
    const { configDef } = await import("@/lib/config-registry");
    const { configExplanation } = await import("@/lib/config-explanations");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    for (const k of ["siteSchemaDescription", "siteSchemaTown", "siteSchemaPriceRange", "siteSchemaProfileLinks", "siteSchemaMapPinOn"]) {
      expect(configDef(k), k).toBeTruthy();
      expect(configExplanation(k)?.what, k).toBeTruthy();
      expect(k in SETTING_DEFAULTS, k).toBe(true);
    }
  });
});
