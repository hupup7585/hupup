import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_WORD_DEFAULTS, SITE_WORD_KEYS, checkSiteWords, siteWordsFrom } from "@/lib/site-words";
import { specFor } from "@/lib/config-registry";
import { configExplanation } from "@/lib/config-explanations";
import { PREVIEW_KEYS } from "@/lib/website-preview";

/*
 * Website Phase W6 (Admin handoff, website part, Nov 30, 2026): the text updates page heading and intro, and the home
 * page Stay Informed label, title and intro, are Admin settings (customer words: draft, "I approve these exact words",
 * history, undo), starting as today's exact words, each with a plain-English explanation. The opt-in (consent) words
 * and the "up to 5 promo texts a year" line stay in code (the A2P opt-in record).
 */
const W6 = {
  siteTextUpdatesHeading: "Get Text Updates",
  siteTextUpdatesIntro: "Choose the texts you’d like from Hup Up Attractions. You can opt out at any time.",
  siteStayKicker: "Never miss a deal",
  siteStayTitle: "Stay Informed",
  siteStayIntro: "Be the first to hear about seasonal deals, specials, and new rentals from Hup Up Attractions.",
} as const;

describe("website Phase W6: more website words in Admin", () => {
  it("the starting words are exactly today's words", () => {
    for (const [k, v] of Object.entries(W6)) expect(SITE_WORD_DEFAULTS[k as keyof typeof W6], k).toBe(v);
    expect(siteWordsFrom({})).toMatchObject({ textUpdatesHeading: W6.siteTextUpdatesHeading, textUpdatesIntro: W6.siteTextUpdatesIntro, stayKicker: W6.siteStayKicker, stayTitle: W6.siteStayTitle, stayIntro: W6.siteStayIntro });
  });

  it("editable in All settings as customer words, each with a plain-English explanation; in the website preview", () => {
    for (const k of Object.keys(W6)) {
      expect(SITE_WORD_KEYS, k).toContain(k);
      expect(specFor(k), k).toMatchObject({ mode: "edit", wording: true, group: k.startsWith("siteTextUpdates") ? "Website: text updates page" : "Website: home page" });
      const e = configExplanation(k)!;
      expect(e.what.length, k).toBeGreaterThan(30);
      expect(e.where.length, k).toBeGreaterThan(10);
      expect((PREVIEW_KEYS as readonly string[]).includes(k), k).toBe(true);
    }
  });

  it("a published change shows; an empty or unsafe value falls back to the starting words", () => {
    expect(siteWordsFrom({ siteStayTitle: "Stay in Touch" }).stayTitle).toBe("Stay in Touch");
    expect(siteWordsFrom({ siteStayTitle: "" }).stayTitle).toBe("Stay Informed");
    expect(siteWordsFrom({ siteTextUpdatesIntro: "<script>x</script>" }).textUpdatesIntro).toBe(W6.siteTextUpdatesIntro);
    expect(checkSiteWords("siteStayIntro", "x".repeat(201))).toMatch(/200 characters/);
  });

  it("both pages read the words from Admin; the consent words and the yearly-limit line stay in code", () => {
    const page = readFileSync("src/app/text-alerts/page.tsx", "utf8");
    expect(page).toContain("{titleCase(c.words.textUpdatesHeading)}</h1>");
    expect(page).toContain("{keepName(c.words.textUpdatesIntro)}</p>");
    const home = readFileSync("src/app/page.tsx", "utf8");
    expect(home).toContain("words={{ kicker: c.words.stayKicker, title: c.words.stayTitle, intro: c.words.stayIntro }}");
    const box = readFileSync("src/components/site/StayInformed.tsx", "utf8");
    expect(box).toContain("<SectionTitle kicker={words.kicker} title={titleCase(words.title)} on=\"tint\" />"); // kicker color for the tint background (Nov 30, 2026)
    expect(box).toContain("{words.intro}</p>");
    expect(box).toContain("Up to {PROMOS_PER_YEAR} promo texts a year, never more.");
  });
});
