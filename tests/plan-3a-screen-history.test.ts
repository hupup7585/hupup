import { describe, expect, it, vi } from "vitest";

/* New plan 3A item 6 (Abraham, Dec 2, 2026): each screen keeps a history of every change made live; Undo this change
   restores that screen as it was before, as a new draft, leaving other screens alone. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { moveLine, toggleLine, type Editor } from "@/lib/ivr/menu-editor";
import { draftEditor, editScreenDraft, liveEditor, publishScreens } from "@/lib/screen-drafts";
import { screenHistory, screenPart, undoScreenChange } from "@/lib/screen-history";

describe("Per-screen history and undo", () => {
  it("lists only the changes that touched the screen; undo restores just that screen as a draft", async () => {
    // 1. bookings menu: move a line down (published)
    await editScreenDraft("book", 1, "t", (e: Editor) => moveLine(e, { layout: "book" }, 0, 1));
    await publishScreens(1, "move the first line");
    // 2. categories menu: turn a line off (published) - does not touch the bookings menu
    await editScreenDraft("cats", 1, "t", (e: Editor) => toggleLine(e, { layout: "cats" }, 0, false));
    await publishScreens(1, "quiet the categories");
    const book = await screenHistory("book");
    const cats = await screenHistory("cats");
    expect(book.map((h) => h.reason)).toEqual(["move the first line"]);
    expect(cats.map((h) => h.reason)).toEqual(["quiet the categories"]);
    expect(cats[0].current).toBe(true);
    expect(book[0].what).toMatch(/lines/);

    // Undo the bookings change: the draft has the bookings menu as built, the categories change stays
    expect(await undoScreenChange("book", book[0].id, 1)).toEqual({});
    const d = (await draftEditor())!;
    expect(screenPart(d, "book").layouts.book).toBeUndefined();
    expect(screenPart(d, "cats")).toEqual(screenPart(await liveEditor(), "cats"));
    // Live is unchanged until Make Live
    expect(screenPart(await liveEditor(), "book").layouts.book).toBeDefined();
    expect(await undoScreenChange("book", 999999, 1)).toEqual({ error: "That change was not found in the history." });
  });

  it("the screen page shows the history with Undo This Change", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("data-screen-history");
    expect(page).toContain("Undo This Change");
  });
});
