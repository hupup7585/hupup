import { describe, expect, it } from "vitest";

/* Abraham's ideas list (Dec 4, 2026), Website #14 delivery area, #18 Google map and profile link, #19 automatic Shabbos
   and Yom Tov banner, #20 invoice PDF button. Every switch Off; draft words on previews only; never Middletown. */
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as W from "@/lib/web-ideas-2";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";
import { titleCase } from "@/lib/title-case";

const PREVIEW = { VERCEL_ENV: "preview" };
const LIVE = { VERCEL_ENV: "production" };

describe("ideas list: #14 #18 #19 #20", () => {
  it("every switch Off to start; nothing shows", async () => {
    for (const k of ["siteZoneMapOn", "siteZoneFeesOn", "siteGoogleMapOn", "siteHolyBannerOn", "siteInvoicePdfOn"]) expect(SETTING_DEFAULTS[k as keyof typeof SETTING_DEFAULTS], k).toBe(false);
    expect(W.zoneWords({}, PREVIEW)).toBeNull();
    expect(W.townFees({ siteZoneTownFees: "Monroe | $15" })).toEqual([]);
    expect(W.googleWords({}, PREVIEW)).toBeNull();
    expect(await W.holyBanner({}, new Date("2026-12-04T17:00:00Z"), PREVIEW)).toBeNull();
    expect(W.invoicePdfLabel({}, PREVIEW)).toBeNull();
  });

  it("draft words on previews only; labels in Title Case; no contractions or ALL CAPS", () => {
    expect(W.zoneWords({ siteZoneMapOn: true }, PREVIEW)).toEqual(W.DRAFT_ZONE_WORDS);
    expect(W.zoneWords({ siteZoneMapOn: true }, LIVE)).toBeNull();
    expect(W.googleWords({ siteGoogleMapOn: true }, LIVE)).toBeNull();
    expect(W.invoicePdfLabel({ siteInvoicePdfOn: true }, PREVIEW)).toBe("Download as PDF");
    expect(W.invoicePdfLabel({ siteInvoicePdfOn: true }, LIVE)).toBeNull();
    expect(W.invoicePdfLabel({ siteInvoicePdfOn: true, siteInvoicePdfLabel: "Save the Invoice" }, LIVE)).toBe("Save the Invoice");
    for (const k of ["heading", "town", "fee", "map"] as const) expect(W.DRAFT_ZONE_WORDS[k]).toBe(titleCase(W.DRAFT_ZONE_WORDS[k]));
    for (const v of Object.values(W.DRAFT_GOOGLE_WORDS)) expect(v).toBe(titleCase(v));
    for (const v of [W.DRAFT_HOLY_BANNER, ...Object.values(W.DRAFT_ZONE_WORDS), ...Object.values(W.DRAFT_GOOGLE_WORDS)]) expect(v).not.toMatch(/n't|'re|'ll|Oops|\b[A-Z]{3,}\b(?<!\bNY)/);
  });

  it("#14: the Google My Maps link made embeddable; towns and fees; Middletown never shown", () => {
    expect(W.zoneEmbedUrl("https://www.google.com/maps/d/viewer?mid=1AbCdEfGhIjKlMnOp&ll=41,-74")).toBe("https://www.google.com/maps/d/embed?mid=1AbCdEfGhIjKlMnOp");
    expect(W.zoneEmbedUrl("https://www.google.com/maps/d/u/0/edit?mid=1AbCdEfGhIjKlMnOp")).toBe("https://www.google.com/maps/d/embed?mid=1AbCdEfGhIjKlMnOp");
    expect(W.zoneEmbedUrl("https://evil.test/maps/d/viewer?mid=1AbCdEfGhIjKlMnOp")).toBeNull();
    const s = { siteZoneMapOn: true, siteZoneFeesOn: true, siteZoneTownFees: "Kiryas Joel | $10\nMonroe | $15\nMiddletown | $25\nbad" };
    expect(W.townFees(s)).toEqual([{ town: "Kiryas Joel", fee: "$10" }, { town: "Monroe", fee: "$15" }]);
    expect(W.checkTownFees("Middletown | $25")).toMatch(/never shown/);
    expect(W.checkTownFees("Monroe")).toMatch(/Town \| fee/);
    expect(W.checkZoneWords("intro: We serve Middletown")).toMatch(/never shown/);
  });

  it("#18: keyless map of the Owner's place; only real Google profile links", () => {
    expect(W.googleEmbedUrl("Hup Up Attractions, Kiryas Joel, NY")).toBe("https://www.google.com/maps?q=Hup%20Up%20Attractions%2C%20Kiryas%20Joel%2C%20NY&output=embed");
    expect(W.googleEmbedUrl("")).toBeNull();
    expect(W.googleEmbedUrl("Middletown NY")).toBeNull();
    expect(W.profileUrl("https://maps.app.goo.gl/abc123")).toBe("https://maps.app.goo.gl/abc123");
    expect(W.profileUrl("https://example.com/x")).toBeNull();
    expect(W.checkProfileUrl("http://g.page/x")).toMatch(/Google Business profile/);
  });

  it("#19: the banner from the same Shabbos times; says Shabbos; only from the days before", async () => {
    const s = { siteHolyBannerOn: true, siteHolyBannerDays: "1" };
    expect(await W.holyBanner(s, new Date("2026-12-02T17:00:00Z"), PREVIEW)).toBeNull(); // Wednesday: too early
    const thu = await W.holyBanner(s, new Date("2026-12-03T17:00:00Z"), PREVIEW);
    expect(thu).toMatch(/^We are closed for Shabbos from Friday at? \d{1,2}:\d{2}\s?PM until Saturday at? \d{1,2}:\d{2}\s?PM\./);
    expect(await W.holyBanner(s, new Date("2026-12-05T17:00:00Z"), PREVIEW)).toMatch(/closed for Shabbos/); // during Shabbos
    expect(await W.holyBanner(s, new Date("2026-12-06T17:00:00Z"), PREVIEW)).toBeNull(); // after
    expect(await W.holyBanner(s, new Date("2026-12-03T17:00:00Z"), LIVE)).toBeNull(); // live: the Owner's words first
    expect(W.checkHolyBanner("Closed for Shabbes")).toMatch(/Shabbos/);
    expect(W.checkHolyBanner("Closed {when}")).toMatch(/Only \{name\}/);
  });

  it("the pages and hooks: Off shows nothing; fixed titles; the PDF uses the same signed link", () => {
    const area = readFileSync("src/app/delivery-area/page.tsx", "utf8");
    expect(area.match(/<h1/g)).toHaveLength(1);
    expect(Object.values(FIXED_PAGE_TITLES)).toContain(/title: "([^"]+)"/.exec(area)![1]);
    const home = readFileSync("src/app/page.tsx", "utf8");
    expect(home).toMatch(/holyNote && <p role="note" data-holy-banner/);
    expect(home).toMatch(/googleMap && \(/);
    const route = readFileSync("src/app/invoice/[id]/pdf/route.ts", "utf8");
    expect(route).toMatch(/verifyInvoiceLink\(id, t, v, e\)/);
    expect(route).toMatch(/invoiceLinkState\(id, \{ t, v, e \}, await invoiceLinkVersion\(id\)\) !== "ok"/);
    expect(route).toMatch(/invoicePdfLabel\(s\)\) return nope\(\)/);
    for (const f of ["src/app/delivery-area/page.tsx", "src/app/invoice/[id]/page.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/uppercase/);
  });
});
