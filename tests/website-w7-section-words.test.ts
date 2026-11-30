import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_WORD_DEFAULTS, SITE_WORD_KEYS, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { PREVIEW_KEYS } from "@/lib/website-preview";
import { titleCase } from "@/lib/title-case";

/*
 * Website Phase W7 (Admin handoff, website part, Nov 30, 2026): the home page section titles, the small labels above
 * them and the hero sticker are Admin settings (customer words), starting as today's exact words, each with a
 * plain-English explanation and in the website preview. Titles and labels are always shown in Title Case (capitals
 * guide), so words published in Admin follow it too. The menu at the top keeps its own words.
 */
const W7 = {
  siteHeroSticker: "Reservations by Phone",
  siteRentalsKicker: "What we rent",
  siteRentalsTitle: "Our Rentals",
  siteWhyTitle: "Why Choose Hup Up Attractions",
  siteHowKicker: "Booking is easy",
  siteHowTitle: "How It Works",
  siteAreaKicker: "Right to your door",
  siteAreaTitle: "Service Area",
  siteHoursKicker: "When to reach us",
  siteHoursTitle: "Our Hours",
  siteContactKicker: "Get in touch",
  siteContactTitle: "Contact Us",
} as const;

describe("website Phase W7: home page section titles in Admin", () => {
  it("the starting words are exactly today's words", () => {
    for (const [k, v] of Object.entries(W7)) expect(SITE_WORD_DEFAULTS[k as keyof typeof W7], k).toBe(v);
    expect(siteWordsFrom({}).sections).toEqual({
      heroSticker: W7.siteHeroSticker, rentalsKicker: W7.siteRentalsKicker, rentalsTitle: W7.siteRentalsTitle, whyTitle: W7.siteWhyTitle,
      howKicker: W7.siteHowKicker, howTitle: W7.siteHowTitle, areaKicker: W7.siteAreaKicker, areaTitle: W7.siteAreaTitle,
      hoursKicker: W7.siteHoursKicker, hoursTitle: W7.siteHoursTitle, contactKicker: W7.siteContactKicker, contactTitle: W7.siteContactTitle,
    });
  });

  it("each is editable in All settings as customer words with a plain-English explanation, and in the website preview", () => {
    for (const k of Object.keys(W7)) {
      expect(SITE_WORD_KEYS, k).toContain(k);
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: "Website: home page" });
      expect(configExplanation(k)?.what, k).toMatch(/now \\"|now "/);
      expect((PREVIEW_KEYS as readonly string[]).includes(k), k).toBe(true);
    }
  });

  it("a published change shows, always in Title Case; an empty value goes back to today's words", () => {
    expect(titleCase(siteWordsFrom({ siteRentalsTitle: "our party rentals" }).sections.rentalsTitle)).toBe("Our Party Rentals");
    expect(siteWordsFrom({ siteContactTitle: "" }).sections.contactTitle).toBe("Contact Us");
  });

  it("the home page and both service area layouts read them from Admin", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    for (const s of ["{titleCase(w.sections.heroSticker)}", "kicker={w.sections.rentalsKicker} title={titleCase(w.sections.rentalsTitle)}", "title={titleCase(w.sections.whyTitle)}", "kicker={w.sections.howKicker} title={titleCase(w.sections.howTitle)}", "kicker={w.sections.hoursKicker} title={titleCase(w.sections.hoursTitle)}", "kicker={w.sections.contactKicker} title={titleCase(w.sections.contactTitle)}"]) expect(page, s).toContain(s);
    for (const f of ["src/components/site/ServiceAreaC.tsx", "src/components/site/ServiceArea.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("kicker={c.words.sections.areaKicker} title={titleCase(c.words.sections.areaTitle)}");
  });
});
