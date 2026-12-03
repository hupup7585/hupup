import { describe, expect, it, vi } from "vitest";

/* Books Spec P0-11 (Dec 3, 2026): the quarterly backup restore test reminder; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { reminders } from "@/lib/books";

const backup = async (today: string) => (await reminders(30, today)).filter((r) => r.kind === "backup");

describe("Books Spec P0-11: backup restore test reminder", () => {
  it("no reminder to start", async () => {
    expect(await backup("2026-12-03")).toEqual([]);
  });
  it("every 3 months after the last test; now when none is recorded", async () => {
    await saveSetting("booksRestoreTest", "quarterly");
    expect(await backup("2026-12-03")).toEqual([expect.objectContaining({ due: "2026-12-03", overdue: false, label: expect.stringMatching(/none recorded/) })]);
    await saveSetting("booksRestoreTestedOn", "2026-11-01");
    expect(await backup("2026-12-03")).toEqual([]); // due 2027-01-31, past the 30 days
    expect(await backup("2027-01-15")).toEqual([expect.objectContaining({ due: "2027-01-31", overdue: false })]);
    expect(await backup("2027-02-10")).toEqual([expect.objectContaining({ due: "2027-01-31", overdue: true })]);
  });
});
