import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, isLocked } from "@/lib/books";

/**
 * Books Spec P3-13 (Abraham, Dec 3, 2026): undo a statement file upload made by mistake (the wrong file, the wrong
 * account). Books Options, "Undo a Statement Upload": "" (today) not shown; "on": Bookkeeping, Bank lists the last
 * uploads with a button to undo one. Nothing is deleted: the upload's lines are set aside as ignored with the note
 * "Import undone", and the matches made by themselves at upload are let go (the books entries are not changed). Refused
 * when a line of the upload was matched by a person, is in a completed reconciliation, or is dated in a locked month.
 */
export const UNDONE = "Import undone";

export async function importUndoOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksImportUndo")) === "on";
}

export type ImportBatch = { key: string; account: string; importName: string; at: Date; lines: number; matched: number; undone: boolean; blocked: string | null };

const keyOf = (l: { account: string; importName: string | null; createdAt: Date }) => `${l.account}|${l.importName ?? ""}|${l.createdAt.toISOString()}`;

async function blockers(lines: (typeof schema.bookBankLines.$inferSelect)[]): Promise<string | null> {
  const matched = lines.filter((l) => l.status === "matched").map((l) => l.id);
  if (matched.length) {
    const auto = new Set((await db.select({ id: schema.auditLog.entityId }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "books.line_auto_matched"), inArray(schema.auditLog.entityId, matched.map(String))))).map((r) => Number(r.id)));
    if (matched.some((id) => !auto.has(id))) return "a line was matched by a person";
  }
  const ids = new Set(lines.map((l) => l.id));
  for (const r of await db.select({ snapshot: schema.bookReconciliations.snapshot }).from(schema.bookReconciliations).where(eq(schema.bookReconciliations.status, "completed")))
    if (r.snapshot.lines.some((x) => ids.has(x.id))) return "a line is in a completed reconciliation";
  for (const m of new Set(lines.map((l) => l.lineDate.slice(0, 7)))) if (await isLocked(`${m}-01`)) return `a line is dated in a locked month (${m})`;
  if (lines.some((l) => l.status === "ignored" && l.matchNote !== UNDONE && !l.matchNote?.startsWith(`${UNDONE} `))) return "a line was set aside by a person";
  return null;
}

/** The last uploads (newest first), each with whether it can be undone. */
export async function importBatches(limit = 10): Promise<ImportBatch[]> {
  const rows = await db.select().from(schema.bookBankLines).orderBy(desc(schema.bookBankLines.createdAt)).limit(5000);
  const by = new Map<string, (typeof rows)[number][]>();
  for (const l of rows) by.set(keyOf(l), [...(by.get(keyOf(l)) ?? []), l]);
  const out: ImportBatch[] = [];
  for (const [key, lines] of [...by.entries()].slice(0, limit)) {
    const undone = lines.every((l) => l.matchNote?.startsWith(UNDONE));
    out.push({ key, account: lines[0].account, importName: lines[0].importName ?? "", at: lines[0].createdAt, lines: lines.length, matched: lines.filter((l) => l.status === "matched").length, undone, blocked: undone ? null : await blockers(lines) });
  }
  return out;
}

export async function undoImport(key: string, userId: number | null): Promise<number> {
  const lines = (await db.select().from(schema.bookBankLines)).filter((l) => keyOf(l) === key);
  if (!lines.length) throw new BooksError("That upload was not found.");
  if (lines.every((l) => l.matchNote?.startsWith(UNDONE))) throw new BooksError("That upload was already undone.");
  const why = await blockers(lines);
  if (why) throw new BooksError(`This upload can't be undone: ${why}. Change those lines one by one instead.`);
  const note = `${UNDONE} (${lines[0].importName ?? "file"})`;
  await db.update(schema.bookBankLines).set({ status: "ignored", matchedEntryIds: [], matchNote: note }).where(inArray(schema.bookBankLines.id, lines.map((l) => l.id)));
  await bookAudit(userId, "statement_import_undone", "book_bank_lines", null, { file: lines[0].importName, account: lines[0].account, lines: lines.length, ids: lines.map((l) => l.id), wasMatched: lines.filter((l) => l.status === "matched").map((l) => ({ id: l.id, entries: l.matchedEntryIds })) });
  return lines.length;
}
