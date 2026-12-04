import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { DRAFT_COOKIE_WORDS, analyticsPathOk, analyticsSetup, checkAds, checkCookieWords, checkGa4, checkPixel } from "@/lib/site-analytics";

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
    expect(analyticsSetup(s, prod)).toEqual({ words: { text: "We use cookies.", accept: "Accept", decline: "No thanks" }, ga4: "G-ABC123XYZ", ads: null, pixel: null, clarity: null, choices: null });
    expect(analyticsSetup(s, { VERCEL_ENV: "preview" })).toBeNull();
    expect(analyticsSetup({ ...s, siteCookieWords: "text: We use cookies." }, prod)).toBeNull();
    expect(analyticsSetup({ ...s, siteGa4Id: "" }, prod)).toBeNull();
    expect(analyticsSetup({ ...s, siteGa4Id: "", siteMetaPixelId: "1234567890123" }, prod)?.pixel).toBe("1234567890123");
  });
  it("Microsoft Clarity (free heat maps; open question built around, Dec 4): empty by default, after Accept only", async () => {
    const { checkClarity } = await import("@/lib/site-analytics");
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteClarityId).toBe("");
    const s = { siteAnalyticsOn: true, siteCookieWords: words, siteClarityId: "abcd1234ef" };
    expect(analyticsSetup(s, prod)?.clarity).toBe("abcd1234ef");
    expect(analyticsSetup({ ...s, siteAnalyticsOn: false }, prod)).toBeNull();
    expect(analyticsSetup(s, { VERCEL_ENV: "preview" })).toBeNull();
    expect(analyticsSetup({ ...s, siteClarityId: "ABC<script>" }, prod)).toBeNull();
    expect(checkClarity("")).toBeNull();
    expect(checkClarity("abcd1234ef")).toBeNull();
    expect(checkClarity("https://clarity.ms/x")).toMatch(/Clarity project code/);
    const src = readFileSync("src/components/site/CookieConsent.tsx", "utf8");
    expect(src).toContain("https://www.clarity.ms/tag/${encodeURIComponent(p.clarity)}");
    expect(src).toMatch(/if \(c === "yes"\) load\(\{ ga4, ads, pixel, clarity \}\)/); // only after Accept
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("clarity={analytics.clarity}");
    expect(src).toMatch(/let loaded = false;\nfunction load\([^)]*\) \{\n  if \(loaded\) return;\n  loaded = true;/); // once per page load (audit Dec 4)
  });
  it("Privacy Policy line (open question built around, Dec 4): only while analytics is on; draft on previews; live needs the Owner's", async () => {
    const { DRAFT_ANALYTICS_PRIVACY_LINE, analyticsPrivacyLine, checkAnalyticsPrivacyLine } = await import("@/lib/site-analytics");
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteAnalyticsPrivacyLine).toBe("");
    expect(analyticsPrivacyLine({}, { VERCEL_ENV: "preview" })).toBeNull();
    expect(analyticsPrivacyLine({ siteAnalyticsOn: true }, { VERCEL_ENV: "preview" })).toBe(DRAFT_ANALYTICS_PRIVACY_LINE);
    expect(analyticsPrivacyLine({ siteAnalyticsOn: true }, prod)).toBeNull();
    expect(analyticsPrivacyLine({ siteAnalyticsOn: true, siteAnalyticsPrivacyLine: "Ours." }, prod)).toBe("Ours.");
    expect(analyticsPrivacyLine({ siteAnalyticsOn: false, siteAnalyticsPrivacyLine: "Ours." }, prod)).toBeNull();
    expect(checkAnalyticsPrivacyLine("a\nb")).toMatch(/plain words/);
    expect(checkAnalyticsPrivacyLine("x".repeat(401))).toMatch(/400/);
  });
  it("change-your-choice link (audit Dec 4): the Owner's label only; empty = none; shows the notice again; decline after Accept reloads", async () => {
    const { checkChoicesLabel } = await import("@/lib/site-analytics");
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteCookieChoicesLabel).toBe("");
    const s = { siteAnalyticsOn: true, siteCookieWords: words, siteGa4Id: "G-ABC123XYZ" };
    expect(analyticsSetup(s, prod)?.choices).toBeNull();
    expect(analyticsSetup({ ...s, siteCookieChoicesLabel: "change your cookie choice" }, prod)?.choices).toBe("Change Your Cookie Choice");
    expect(analyticsSetup({ ...s, siteCookieChoicesLabel: "<b>x</b>" }, prod)?.choices).toBeNull();
    expect(checkChoicesLabel("x".repeat(41))).toMatch(/40/);
    const src = readFileSync("src/components/site/CookieConsent.tsx", "utf8");
    expect(src).toMatch(/if \(!choices\) return null;/);
    expect(src).toMatch(/onClick=\{\(\) => setChoice\(null\)\}/);
    expect(src).toMatch(/if \(c === "no" && loaded\) \{\n\s*window\.location\.reload\(\);/);
    expect(src).toMatch(/if \(!ok \|\| choice === "unknown"\) return null;/); // never on private links, nothing before reading the choice
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("choices={analytics.choices}");
  });
  it("previews show the notice for review (audit Dec 4): draft words, never a code; live site unchanged", async () => {
    const { analyticsPreview } = await import("@/lib/site-analytics");
    const preview = { VERCEL_ENV: "preview" };
    expect(analyticsPreview({}, preview)).toBeNull();
    const p = analyticsPreview({ siteAnalyticsOn: true, siteGa4Id: "G-ABC123XYZ", siteClarityId: "abcd1234ef", siteCookieWords: "accept: Sure" }, preview)!;
    expect(p.words).toEqual({ ...DRAFT_COOKIE_WORDS, accept: "Sure" });
    expect([p.ga4, p.ads, p.pixel, p.clarity, p.choices]).toEqual([null, null, null, null, null]);
    expect(analyticsPreview({ siteAnalyticsOn: true }, prod)).toBeNull();
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("a.analyticsSetup(st) ?? a.analyticsPreview(st)");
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
