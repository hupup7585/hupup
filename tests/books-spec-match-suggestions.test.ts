import { describe, expect, it, vi } from "vitest";

/*
 * Books Spec (Abraham, Dec 3, 2026), 4.2 and 13 (P1-23, P5-11): suggestions for bank lines still waiting, with how sure
 * and why; Off to start; never matched or booked by themselves.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { suggestFor, suggestionsOn } from "@/lib/bank-suggest";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const entry = async (date: string, kind: string, cents: number) => (await db.insert(schema.bookEntries).values({ entryDate: date, kind: kind as never, category: "Bookings", amountCents: cents, method: "check" }).returning())[0];
const line = async (date: string, description: string, cents: number, status = "unmatched", note: string | null = null, ids: number[] = []) =>
  (await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: date, description, amountCents: cents, status, matchNote: note, matchedEntryIds: ids }).returning())[0];

describe("Books Spec P1-23: match suggestions", () => {
  it("Off to start", async () => {
    expect(BOOKS_OPTIONS.find((x) => x.key === "booksMatchSuggestions")!.choices!.map((c) => c.value)).toEqual(["", "on"]);
    expect(await suggestionsOn()).toBe(false);
  });

  it("an entry with the same amount: High when it is the only one within 3 days, Medium when several could fit", async () => {
    const e = await entry("2026-11-02", "income", 31500);
    const l = await line("2026-11-03", "DEPOSIT", 31500);
    expect((await suggestFor([l])).get(l.id)).toEqual({ kind: "entry", entryId: e.id, confidence: "High", reason: "Same amount, 1 day apart" });
    await entry("2026-11-20", "income", 7700);
    await entry("2026-11-22", "income", 7700);
    const l2 = await line("2026-11-21", "DEPOSIT", 7700);
    expect((await suggestFor([l2])).get(l2.id)).toMatchObject({ kind: "entry", confidence: "Medium", reason: "Same amount, 1 day apart; 2 entries could fit" });
  });

  it("money in never suggests an expense; an entry already matched is never suggested", async () => {
    const x = await entry("2026-10-05", "expense", 4400);
    const l = await line("2026-10-05", "REFUND", 4400);
    expect((await suggestFor([l])).get(l.id)).toBeUndefined();
    await line("2026-10-06", "PAID", -4400, "matched", "x", [x.id]);
    const l2 = await line("2026-10-06", "SHOP", -4400);
    expect((await suggestFor([l2])).get(l2.id)).toBeUndefined();
  });

  it("money out with no entry: the category used before for the same first word", async () => {
    await line("2026-09-01", "SHELL OIL 123", -5000, "matched", "Added to the books as number 9 (Fuel)");
    await line("2026-09-08", "SHELL OIL 456", -6000, "matched", "Added to the books as number 10 (Fuel)");
    const l = await line("2026-09-15", "SHELL OIL 789", -7123);
    expect((await suggestFor([l])).get(l.id)).toEqual({ kind: "category", category: "Fuel", confidence: "Medium", reason: 'Used 2 times before for lines starting "SHELL"' });
  });

  it("a suggestion is only a button: nothing in the suggestions file writes", () => {
    expect(readFileSync("src/lib/bank-suggest.ts", "utf8")).not.toMatch(/\.insert\(|\.update\(|\.delete\(/);
  });
});
