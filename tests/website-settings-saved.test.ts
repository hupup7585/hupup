import { describe, expect, it, vi } from "vitest";

/*
 * Website plan items 66-69 (Dec 2, 2026): a website setting the Owner saves in Admin must actually be read by the website.
 * getSettings loads only keys that have a starting value (SETTING_DEFAULTS), so every Website setting needs one; this
 * guards that, and saves each new one and reads it back the way the website does.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS, getSettings, saveSetting } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { homeSections } from "@/lib/home-sections";
import { sitePages } from "@/lib/site-pages";
import { siteColors } from "@/lib/site-colors";
import { legalBlocks } from "@/lib/legal-pages";

describe("every Website setting is read once saved", () => {
  it("each Admin setting in a Website group has a starting value (or getSettings would ignore it)", async () => {
    const { PREVIEW_KEYS } = await import("@/lib/website-preview");
    const { LEGAL_PAGES } = await import("@/lib/legal-pages");
    const keys = [...PREVIEW_KEYS, ...Object.values(LEGAL_PAGES).flatMap((p) => [p.textKey, p.dateKey]), "termsLiveOn"];
    const missing = keys.filter((k) => !(k in (SETTING_DEFAULTS as Record<string, unknown>)));
    expect(missing).toEqual([]);
    // and each one is an Admin setting in a Website group (so the Owner can change it)
    for (const k of keys) expect(configDefs().find((d) => d.key === k)?.group, k).toMatch(/^Website:/);
  });

  it("saved values come back: sections, pages, logo, colors, legal text and the Terms switch", async () => {
    await saveSetting("siteHomeSections" as never, "top\nwhy off\nrentals\nhow\narea\ncall\nhours\ncontact\nstay" as never);
    await saveSetting("sitePages" as never, "tips | Party Tips | on | menu\nBook early." as never);
    await saveSetting("siteLogoUrl" as never, "https://example.com/logo.png" as never);
    await saveSetting("siteColors" as never, "yellow #FFC107" as never);
    await saveSetting("legalPrivacyText" as never, "## Promise\nWe never sell your information." as never);
    await saveSetting("termsLiveOn" as never, true as never);
    const s = (await getSettings()) as Record<string, unknown>;
    expect(homeSections(s.siteHomeSections).find((x) => x.key === "why")).toEqual({ key: "why", on: false });
    expect(sitePages(s.sitePages).map((p) => p.slug)).toEqual(["tips"]);
    expect(s.siteLogoUrl).toBe("https://example.com/logo.png");
    expect(siteColors(s.siteColors).yellow).toBe("#ffc107");
    expect(legalBlocks(s.legalPrivacyText)).toEqual([{ heading: "Promise" }, { paragraph: "We never sell your information." }]);
    expect(s.termsLiveOn).toBe(true);
  });
});
