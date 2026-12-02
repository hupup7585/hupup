import { describe, expect, it } from "vitest";
import { SITE_WORD_DEFAULTS, SITE_WORD_KEYS, siteWordsFrom } from "@/lib/site-words";
import { websiteSections } from "@/lib/website-preview-sections";

/*
 * Admin > Website preview (website Phase W5), section by section: every website word in Admin (W2 and W6-W9) shows in
 * its section, live beside how it will look once the drafts are published, so the Owner sees each change in place.
 */
describe("website preview: every website word in its section", () => {
  it("each Admin website word appears in the section view, and a draft shows as changed beside the live words", () => {
    // give every word its own marker, as if each had a draft
    const marked = Object.fromEntries(SITE_WORD_KEYS.map((k) => [k, k === "siteWhyList" ? `MARK-${k}` : k === "sitePayReviewTitle" ? `MARK-${k} {number}` : k === "sitePaidBeingConfirmed" ? `MARK-${k} {order}` : k === "sitePaidFailedLine" ? `MARK-${k} {phone}` : k === "siteNavLinks" ? `MARK-${k} | /#top` : k === "siteBusinessPhone" ? "(845) 555-0000" : k === "siteBusinessEmail" ? "mark@example.com" : `MARK-${k}`]));
    const live = siteWordsFrom({});
    const draft = siteWordsFrom(marked);
    const sections = websiteSections(live, draft);
    const drafts = sections.flatMap((s) => s.items.map((i) => i.draft)).join("\n");
    for (const k of SITE_WORD_KEYS) expect(drafts, k).toContain(k === "siteBusinessPhone" ? "(845) 555-0000" : k === "siteBusinessEmail" ? "mark@example.com" : `MARK-${k}`);
    // nothing changed: every item the same on both sides
    for (const s of websiteSections(live, live)) for (const i of s.items) expect(i.live, `${s.section}: ${i.label}`).toBe(i.draft);
  });

  it("the sections follow the page order, the other pages last", () => {
    expect(websiteSections(siteWordsFrom({}), siteWordsFrom({})).map((s) => s.section)).toEqual([
      "Top of the home page",
      "Our Rentals",
      "Catalog card (in Our Rentals)",
      "Why Choose Hup Up Attractions",
      "How It Works",
      "Service Area",
      "Yellow call band",
      "Our Hours",
      "Contact Us",
      "Stay Informed (bottom of the home page)",
      "Get Text Updates page",
      "Pay page and after paying",
      "Business details (every page)",
      "Menu links (every page and the footer)",
      "Footer (every page)",
    ]);
    expect(SITE_WORD_DEFAULTS.siteSlogan).toBe("Bringing Something Special to Every Occasion");
  });
});
