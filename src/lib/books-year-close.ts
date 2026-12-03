import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, salesTaxPeriods } from "@/lib/books";

/**
 * Books deep check B-43 (Dec 3, 2026): close the year. A checklist on Settings: every month locked (or locked by this
 * step), bank lines all matched, every sales tax return filed, the 1099 list checked, the opening balance for next year
 * set from the closing cash. The facts the books know are shown beside each line; the Owner ticks each one, and only
 * when all five are ticked are the year's twelve months locked (with a confirmation). Nothing else changes.
 */
export const YEAR_CLOSE_STEPS = [
  { key: "months", label: "Every month of the year is checked with the accountant (they are all locked by this step)" },
  { key: "bank", label: "Every bank and card statement line is matched" },
  { key: "tax", label: "Every sales tax return of the year is filed and paid" },
  { key: "1099", label: "The 1099 list is checked" },
  { key: "opening", label: "The opening balance for next year is set from the closing cash" },
] as const;

/** The checklist: the five steps above (locked, always there; rule R7), then the Owner's own extra steps from Books
 * Options "Year-End Extra Steps" (one per line; empty = none, today). Every step must be ticked to close the year. */
export async function yearCloseSteps(): Promise<{ key: string; label: string; own?: true }[]> {
  const { parseLabelList, labelKeys } = await import("@/lib/books-list-parse");
  const own = parseLabelList(await (await import("@/lib/books-options")).booksOptionNow("booksYearCloseExtra"), 10).list;
  const core: { key: string; label: string; own?: true }[] = YEAR_CLOSE_STEPS.map((s) => ({ key: s.key, label: s.label }));
  // every line the Owner wrote is a step (two long lines that start the same were one key, and the second was dropped)
  const keys = labelKeys(own, core.map((s) => s.key));
  own.forEach((label, i) => core.push({ key: keys[i], label, own: true }));
  return core;
}

export async function yearCloseStatus(year: number) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const locks = await db.select().from(schema.bookLocks).where(and(gte(schema.bookLocks.month, months[0]), lte(schema.bookLocks.month, months[11])));
  const locked = locks.filter((l) => l.status === "locked").map((l) => l.month);
  const [{ n: unmatched }] = (await db.select({ n: sql<number>`count(*)::int` }).from(schema.bookBankLines).where(and(eq(schema.bookBankLines.status, "unmatched"), gte(schema.bookBankLines.lineDate, from), lte(schema.bookBankLines.lineDate, to)))) as { n: number }[];
  const { booksSettings, salesTaxFrequency } = await import("@/lib/books-settings");
  const periods = salesTaxPeriods(year, salesTaxFrequency(await booksSettings()));
  const filed = await db.select({ label: schema.bookTaxFilings.periodLabel }).from(schema.bookTaxFilings);
  const filedSet = new Set(filed.map((f) => f.label));
  const { balanceSheet } = await import("@/lib/books-reports");
  const closingCash = (await balanceSheet(to)).cash;
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  return {
    year,
    lockedMonths: locked.length,
    unmatchedBankLines: Number(unmatched),
    taxFiled: periods.filter((p) => filedSet.has(p.label)).length,
    taxPeriods: periods.length,
    closingCashCents: closingCash,
    nextOpening: { date: String(st.bookOpeningDate ?? ""), cents: Number(st.bookOpeningCashCents ?? 0) || 0 },
    allLocked: locked.length === 12,
  };
}

export async function closeYear(year: number, ticked: string[], userId: number | null, today: string) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BooksError("Choose the year.");
  if (`${year}-12-31` >= today) throw new BooksError("A year can be closed only after it ends.");
  const missing = (await yearCloseSteps()).filter((s) => !ticked.includes(s.key));
  if (missing.length) throw new BooksError(`Tick every step first. Still to tick: ${missing.map((s) => s.label.split(" (")[0]).join("; ")}.`);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  for (const month of months)
    await db.insert(schema.bookLocks).values({ month, lockedBy: userId }).onConflictDoUpdate({ target: schema.bookLocks.month, set: { status: "locked", lockedBy: userId, lockedAt: new Date() } });
  await bookAudit(userId, "year_closed", "book_lock", String(year), { ticked });
  return months.length;
}
