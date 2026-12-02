import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { libraryStatus, recordingLibrary, type LibraryEntry } from "@/lib/recording-library";

/* New plan 3F items 2, 3 and 8 (Abraham, Dec 2, 2026): every line's status in the plan's words, a status filter,
   grouped by extension in caller order with a Shared lines group, 50 per page. */
const entry = (over: Partial<LibraryEntry>): LibraryEntry => ({ key: "x", label: "X", text: "x", group: "g", kind: "one", slotKeys: ["x"], screens: ["menu"], files: ["a"], unused: false, ...over });

describe("Recordings library statuses", () => {
  it("waiting, uploaded not in use, live, not used", () => {
    expect(libraryStatus(entry({}), new Set(), new Set())).toBe("waiting");
    expect(libraryStatus(entry({}), new Set(), new Set(["x"]))).toBe("uploaded");
    expect(libraryStatus(entry({}), new Set(["x"]), new Set(["x"]))).toBe("live");
    expect(libraryStatus(entry({ unused: true }), new Set(["x"]), new Set())).toBe("unused");
    expect(libraryStatus(entry({ kind: "legacy" }), new Set(["x"]), new Set())).toBe("unused");
    // a line in pieces is live only when every piece has its recording chosen
    expect(libraryStatus(entry({ kind: "pieces", slotKeys: ["x#1", "x#2"] }), new Set(["x#1"]), new Set())).toBe("uploaded");
    expect(libraryStatus(entry({ kind: "pieces", slotKeys: ["x#1", "x#2"] }), new Set(["x#1", "x#2"]), new Set())).toBe("live");
  });
  it("every real line gets a status", () => {
    for (const e of recordingLibrary()) expect(["waiting", "uploaded", "live", "unused"]).toContain(libraryStatus(e, new Set(), new Set()));
  });
  it("the page filters by status, groups by extension and shows 50 per page", () => {
    const page = readFileSync("src/app/admin/(app)/phone/library/page.tsx", "utf8");
    expect(page).toContain("const PER_PAGE = 50");
    expect(page).toContain('name="status"');
    expect(page).toContain("data-library-ext");
    expect(page).toContain('"Shared lines"');
  });
});
