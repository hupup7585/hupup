import { describe, expect, it, vi } from "vitest";

/* Books Spec P3-13 (Dec 3, 2026): undo a statement upload; nothing deleted; refused when a person already used it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq as dEq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { bookAudit } from "@/lib/books";
import { importBatches, importUndoOn, undoImport, UNDONE } from "@/lib/books-import-undo";

const upload = async (name: string, at: string, lines: { d: string; c: number; status?: string }[]) =>
  db.insert(schema.bookBankLines).values(lines.map((l) => ({ account: "bank", importName: name, lineDate: l.d, description: `Line ${l.c}`, amountCents: l.c, status: l.status ?? "unmatched", createdAt: new Date(at) }))).returning();

describe("Books Spec P3-13: undo a statement upload", () => {
  it("off to start", async () => {
    expect(await importUndoOn()).toBe(false);
    await saveSetting("booksImportUndo", "on");
    expect(await importUndoOn()).toBe(true);
  });

  it("sets the upload's lines aside (auto matches let go), keeps every row, once", async () => {
    const rows = await upload("wrong.csv", "2026-12-03T10:00:00Z", [{ d: "2026-11-20", c: 1000 }, { d: "2026-11-21", c: 2000, status: "matched" }]);
    await db.update(schema.bookBankLines).set({ matchedEntryIds: [5] }).where(dEq(schema.bookBankLines.id, rows[1].id));
    await bookAudit(null, "line_auto_matched", "book_bank_line", rows[1].id, { entries: [5] });
    const b = (await importBatches()).find((x) => x.importName === "wrong.csv")!;
    expect(b).toMatchObject({ lines: 2, matched: 1, undone: false, blocked: null });
    expect(await undoImport(b.key, null)).toBe(2);
    const after = await db.select().from(schema.bookBankLines);
    expect(after).toHaveLength(2);
    expect(after.every((l) => l.status === "ignored" && l.matchNote === `${UNDONE} (wrong.csv)` && l.matchedEntryIds.length === 0)).toBe(true);
    expect((await importBatches()).find((x) => x.importName === "wrong.csv")!.undone).toBe(true);
    await expect(undoImport(b.key, null)).rejects.toThrow("already undone");
  });

  it("refused when a line was matched by a person, or is in a locked month", async () => {
    await upload("hand.csv", "2026-12-03T11:00:00Z", [{ d: "2026-11-22", c: 3000, status: "matched" }]);
    const b = (await importBatches()).find((x) => x.importName === "hand.csv")!;
    expect(b.blocked).toBe("a line was matched by a person");
    await expect(undoImport(b.key, null)).rejects.toThrow("matched by a person");
    await upload("old.csv", "2026-12-03T12:00:00Z", [{ d: "2026-01-10", c: 4000 }]);
    await db.insert(schema.bookLocks).values({ month: "2026-01", status: "locked" } as never);
    const o = (await importBatches()).find((x) => x.importName === "old.csv")!;
    expect(o.blocked).toBe("a line is dated in a locked month (2026-01)");
  });
});
