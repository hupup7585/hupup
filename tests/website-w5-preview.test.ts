import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Website Phase W5 (Admin handoff, Nov 27, 2026): Admin > Website preview shows the website live beside the open drafts.
   It only reads: nothing is published, the public site keeps its words. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { websitePreview } from "@/lib/website-preview";
import { saveDraft } from "@/lib/config-versions";
import { SLOGAN, WEBSITE_HOURS_NOTE } from "@/lib/site-copy";
import { SEO_PAGES } from "@/lib/site-seo";
import { clearSettingsCache, getSettings } from "@/lib/settings";
import { siteWordsFrom } from "@/lib/site-words";

describe("website preview (W5)", () => {
  it("no drafts: both sides are the same, every website setting listed", async () => {
    const p = await websitePreview();
    expect(p.draftCount).toBe(0);
    expect(p.words.draft).toEqual(p.words.live);
    expect(p.words.live.slogan).toBe(SLOGAN);
    expect(p.rows.map((r) => r.key)).toEqual(expect.arrayContaining(["siteSlogan", "seoHomeTitle", "siteCatalogCardOn", "siteCatalogSendsPerAddressPerDay"]));
    expect(p.rows).toHaveLength(15 + 2 + 5 + 12 + 11 + 10 + 10 + 2 + 1 + 7 + 9 + 3 + 1 + 4 + 4 + 7 + 1 + 5 + 2 + 1 + 1 + 1 + 7 + 1 + 3 + 2 + 1 + 2 + 3 + 1 + 4 + 2 + 2 + 14 + 2 + 2 + 22); // + new plan inquiry forms (2 switches, words, limit) // + decided items (14 website looks, 2 photos, 2 YES-way lines) // + WB-34 (code box way, own words) // + WB-51 (logo source, uploaded logo) // + WB-38 (3 logo switches, card style) // + WB-37 (section breaks) // + WB-36 (catalog text way and its 2 words) // + WB-46 (form failure line) // + WB-53 (Google Friday hours) // + WB-39 (Service Area line) // + deep check W-10 (reviews) // + deep check W-09 (visit counter) // + deep check W-08 (item and town pages) // + deep check W-06 (Items block prices) // + deep check W-11 (keyboard and screen-reader helps) // + deep check W-14 (website text limit) // + deep check W-01 (website promotions box words and switch) // + deep check W-05 (5 Google business details) // + long list item 8 (booking addresses) // + website plan item 69 (3 legal texts, 3 dates, the Terms switch) // + the line after the right sign-up code (Dec 1, 2026) + website plan item 66 (6 Service Area words, footer description; 9 pay page words; 3 buttons; menu links; 4 business details; sections, pages, logo, colors) // + website Phase W9 (10 labels and footer headings) // + website Phase W8 (11 catalog card words) // + website Phase W7 (12 section words) // + the two lines after a website text sign-up (Nov 30, 2026) + website Phase W6 (5 words)
  });
  it("drafts show on the draft side only; nothing is published and the public site keeps its words", async () => {
    await saveDraft("siteHoursNote", "Book by phone any time.", null, "preview test");
    await saveDraft("seoPrivacyTitle", "Your Privacy | Hup Up Attractions", null, "preview test");
    await saveDraft("siteCatalogCardOn", "off", null, "preview test");
    const before = await db.select().from(schema.appSettings);
    const p = await websitePreview();
    expect(p.draftCount).toBe(3);
    expect([p.words.live.hoursNote, p.words.draft.hoursNote]).toEqual([WEBSITE_HOURS_NOTE, "Book by phone any time."]);
    const priv = p.seo.find((s) => s.page === "privacy")!;
    expect([priv.live.title, priv.draft.title]).toEqual([SEO_PAGES.privacy.title, "Your Privacy | Hup Up Attractions"]);
    expect([p.switches.live.cardOn, p.switches.draft.cardOn]).toEqual([true, false]);
    expect(p.rows.find((r) => r.key === "siteHoursNote")).toMatchObject({ draft: "Book by phone any time.", draftBy: "preview test" });
    // read only: no live value changed, the drafts are still drafts
    expect(await db.select().from(schema.appSettings)).toEqual(before);
    const drafts = await db.select().from(schema.configVersions).where(eq(schema.configVersions.status, "draft"));
    expect(drafts).toHaveLength(3);
    clearSettingsCache();
    expect(siteWordsFrom(await getSettings()).hoursNote).toBe(WEBSITE_HOURS_NOTE);
  });
  it("the page is Owner only, has one H1, reads only, and is in the Settings menu", () => {
    const src = readFileSync("src/app/admin/(app)/website/page.tsx", "utf8");
    expect(src).toContain("await requireOwner();");
    expect(src.match(/<h1/g)).toHaveLength(1);
    expect(src).not.toMatch(/"use server"|publishDraft|saveDraft|db\.(insert|update|delete)/);
    // Abraham, Nov 28, 2026, 11:49 PM: every settings page is on the one Settings page (tiles), not in the menu
    expect(readFileSync("src/lib/settings-tiles.ts", "utf8")).toContain('["/admin/website", "Website preview (live beside the drafts)"]');
  });
});
