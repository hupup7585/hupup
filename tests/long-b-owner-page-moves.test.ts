import { describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): the Owner's page route with page dates (P1-15) and moves and noindex (P1-17), for real. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { addDaysISO } from "@/lib/jewish-calendar";
import { todayISO } from "@/lib/dates";

const PAGES = "party-tips | Party Tips | on | menu\nPlan the party early.";
const route = () => import("@/app/p/[slug]/page");

describe("Owner page route", () => {
  it("off switches: the page shows; an old name is not found", async () => {
    await saveSetting("sitePages" as never, PAGES as never);
    const m = await route();
    expect(renderToStaticMarkup(await m.default({ params: Promise.resolve({ slug: "party-tips" }) }))).toContain("Plan the party early.");
    await expect(m.default({ params: Promise.resolve({ slug: "tips" }) })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND|404/);
  });
  it("moves on: the old name sends a permanent move; noindex shows in the page settings", async () => {
    await saveSetting("sitePageSeoOn" as never, true as never);
    await saveSetting("sitePageMoves" as never, "tips | party-tips" as never);
    await saveSetting("sitePageSeo" as never, "party-tips | noindex | /photos/castle.jpg" as never);
    const m = await route();
    await expect(m.default({ params: Promise.resolve({ slug: "tips" }) })).rejects.toThrow(/NEXT_REDIRECT/);
    const meta = await m.generateMetadata({ params: Promise.resolve({ slug: "party-tips" }) });
    expect(meta.robots).toMatchObject({ index: false });
    expect(meta.openGraph).toMatchObject({ images: ["/photos/castle.jpg"] });
    await saveSetting("sitePageSeoOn" as never, false as never);
  });
  it("dates on: a page starting tomorrow is not found today", async () => {
    await saveSetting("sitePageScheduleOn" as never, true as never);
    await saveSetting("sitePageSchedule" as never, `party-tips | ${addDaysISO(todayISO(), 1)} | -` as never);
    const m = await route();
    await expect(m.default({ params: Promise.resolve({ slug: "party-tips" }) })).rejects.toThrow();
    await saveSetting("sitePageSchedule" as never, `party-tips | ${todayISO()} | -` as never);
    expect(renderToStaticMarkup(await m.default({ params: Promise.resolve({ slug: "party-tips" }) }))).toContain("Plan the party early.");
    await saveSetting("sitePageScheduleOn" as never, false as never);
  });
  it("moves follow to the last page, and never move permanently to a page that is off (long list A)", async () => {
    const { pageFinalMove } = await import("@/lib/page-seo");
    expect(pageFinalMove({ sitePageSeoOn: true, sitePageMoves: "a | b\nb | party-tips" }, "a")).toBe("party-tips");
    await saveSetting("sitePageSeoOn" as never, true as never);
    await saveSetting("sitePageMoves" as never, "tips | party-tips" as never);
    await saveSetting("sitePages" as never, PAGES.replace("| on |", "| off |") as never);
    const m = await route();
    await expect(m.default({ params: Promise.resolve({ slug: "tips" }) })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND|404/);
    await saveSetting("sitePages" as never, PAGES as never);
    await expect(m.default({ params: Promise.resolve({ slug: "tips" }) })).rejects.toThrow(/NEXT_REDIRECT/);
    await saveSetting("sitePageSeoOn" as never, false as never);
  });
});
