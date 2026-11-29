import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D19 (CLAUDE.md: a unique title and meta description per page): Admin refuses a website title or
   description that another page already uses (its published one or its starting one). Before the fix two pages could be
   published with the same title (checked only against the starting titles) or the same description (never checked). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveDraft, publishDraft } from "@/lib/config-versions";
import { SEO_PAGES } from "@/lib/site-seo";

describe("D19: each page its own title and description", () => {
  it("a title published on Home cannot then be used on Privacy; a description copied from another page is refused", async () => {
    const t = "Party Rentals in Kiryas Joel, NY | Hup Up Attractions";
    const d = await saveDraft("seoHomeTitle", t, null, "test");
    await publishDraft("seoHomeTitle", d.id, null, { approveWords: true });
    await expect(saveDraft("seoPrivacyTitle", t, null, "test")).rejects.toThrow(/its own title/);
    await expect(saveDraft("seoPrivacyDescription", SEO_PAGES.home.description, null, "test")).rejects.toThrow(/its own description/);
  });
  it("a page's own new, unused title is accepted", async () => {
    await expect(saveDraft("seoPrivacyTitle", "Our Privacy Promise | Hup Up Attractions", null, "test")).resolves.toBeTruthy();
  });
});
