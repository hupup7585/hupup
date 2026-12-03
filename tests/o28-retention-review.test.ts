import { describe, expect, it, vi } from "vitest";

/* O28 (Phase 1): counts of old texts, calls and voicemails, to decide retention. Off (0) by default; deletes nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { retentionReview } from "@/lib/retention-review";

describe("O28 old data count", () => {
  it("off by default, and it never deletes or changes anything", async () => {
    expect(SETTING_DEFAULTS.retentionReviewYears).toBe("0");
    expect(await retentionReview(0)).toEqual([]);
    expect(readFileSync("src/lib/retention-review.ts", "utf8")).not.toMatch(/\.delete\(|\.update\(|\.insert\(/);
  });
  it("on: one count per kind of data", async () => {
    const rows = await retentionReview(3, new Date("2026-12-03T12:00:00Z"));
    expect(rows.map((r) => r.label)).toEqual(["Text messages (in and out)", "Phone calls", "Call steps (what was pressed)", "Voicemails not deleted"]);
    expect(rows.every((r) => r.older === 0)).toBe(true);
  });
});
