import { describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): a page template saves as a DRAFT of the pages list (P1-18); the live site keeps today's
   pages until the Owner publishes with his approval of the exact words, and the new page is off even then. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveDraft, publishDraft } from "@/lib/config-versions";
import { getBaseSettings, saveSetting } from "@/lib/settings";
import { withTemplatePage } from "@/lib/page-templates";
import { sitePages } from "@/lib/site-pages";

describe("page template draft", () => {
  it("draft only; publishing needs the words approval; the new page stays off", async () => {
    const now = "about | About Us | on | menu\nWe bring the fun.";
    await saveSetting("sitePages" as never, now as never);
    const v = await saveDraft("sitePages", withTemplatePage(now, "faq")!, null, "New page from the Questions Page template");
    expect(String(((await getBaseSettings()) as Record<string, unknown>).sitePages)).toBe(now); // live unchanged
    const id = (v as { id?: number }).id ?? (v as { version?: { id: number } }).version?.id;
    await expect(publishDraft("sitePages", Number(id), null)).rejects.toThrow();
    await publishDraft("sitePages", Number(id), null, { approveWords: true });
    const pages = sitePages(((await getBaseSettings()) as Record<string, unknown>).sitePages);
    expect(pages.map((p) => [p.slug, p.on])).toEqual([["about", true], ["new-page-1", false]]);
  });
});
