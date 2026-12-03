import { describe, expect, it, vi } from "vitest";

/* Decided item B1 (Nov 8, 2026): every Bookkeeping tab (the default, kept). The alternative, the simple view, leaves
   the other tabs out of the menu; nothing in the books changes. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { BOOK_TABS, SIMPLE_BOOK_TABS } from "@/lib/bookkeeping-tabs";
import { bookTabNamesForMenu } from "@/lib/bookkeeping-tab-names";

describe("Bookkeeping view", () => {
  it("decided (default): every tab has its name", async () => {
    const n = await bookTabNamesForMenu();
    expect(BOOK_TABS.every(([k]) => n[k])).toBe(true);
  });
  it("simple: only the money in and out tabs", async () => {
    await saveSetting("booksSimpleMode", "simple");
    const n = await bookTabNamesForMenu();
    expect(BOOK_TABS.filter(([k]) => n[k]).map(([k]) => k).sort()).toEqual([...SIMPLE_BOOK_TABS].sort());
  });
  it("the side menu leaves out a tab with no name", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('bookNames?.[href.slice("/admin/bookkeeping?tab=".length)] === ""');
  });
});
