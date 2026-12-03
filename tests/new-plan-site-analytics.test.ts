import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { analyticsPathOk, analyticsSetup, checkAds, checkCookieWords, checkGa4, checkPixel } from "@/lib/site-analytics";

/* New plan, difference 8 (GA4, Google Ads, Meta pixel) and the cookie notice as a switch (Abraham, Dec 3, 2026,
   1:39 PM). Free; Off; live site only; nothing loads before Accept; notice words must be his. */
const prod = { VERCEL_ENV: "production" };
const words = "text: We use cookies.\naccept: Accept\ndecline: No thanks";

describe("analytics and cookie notice", () => {
  it("Off by default: nothing", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteAnalyticsOn, d.siteGa4Id, d.siteAdsId, d.siteMetaPixelId, d.siteCookieWords]).toEqual([false, "", "", "", ""]);
    expect(analyticsSetup({}, prod)).toBeNull();
  });
  it("needs the switch, the live site, all three notice words and at least one valid ID", () => {
    const s = { siteAnalyticsOn: true, siteCookieWords: words, siteGa4Id: "G-ABC123XYZ" };
    expect(analyticsSetup(s, prod)).toEqual({ words: { text: "We use cookies.", accept: "Accept", decline: "No thanks" }, ga4: "G-ABC123XYZ", ads: null, pixel: null });
    expect(analyticsSetup(s, { VERCEL_ENV: "preview" })).toBeNull();
    expect(analyticsSetup({ ...s, siteCookieWords: "text: We use cookies." }, prod)).toBeNull();
    expect(analyticsSetup({ ...s, siteGa4Id: "" }, prod)).toBeNull();
    expect(analyticsSetup({ ...s, siteGa4Id: "", siteMetaPixelId: "1234567890123" }, prod)?.pixel).toBe("1234567890123");
  });
  it("ID and word checks", () => {
    expect(checkGa4("G-ABC123XYZ")).toBeNull();
    expect(checkGa4("UA-1234")).toMatch(/G-/);
    expect(checkAds("AW-123456789")).toBeNull();
    expect(checkPixel("12ab")).toMatch(/numbers/);
    expect(checkCookieWords("accept: " + "x".repeat(31))).toMatch(/30/);
  });
  it("never on Admin or a customer's private links; scripts load only after Accept", () => {
    for (const p of ["/admin", "/pay/1", "/paid", "/invoice/2", "/unsubscribe/x", "/api/visit"]) expect(analyticsPathOk(p)).toBe(false);
    expect(analyticsPathOk("/")).toBe(true);
    const c = readFileSync("src/components/site/CookieConsent.tsx", "utf8");
    expect(c).toContain('if (c === "yes" && ok) load(');
    expect(c).toContain('if (c === "yes") load(');
    expect(c.indexOf("load(")).toBeGreaterThan(0);
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("{analytics && <CookieConsent");
  });
});
