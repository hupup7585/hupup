import { and, eq, gte, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO } from "@/lib/jewish-calendar";

/**
 * Books Spec (Abraham, Dec 3, 2026), 4.2 and 13 (P1-23, P5-11): suggestions for bank lines still waiting, each with how
 * sure it is and why. Books Options, "Match Suggestions": "" (today) none; "on": a suggestion under each waiting line.
 * A suggestion never matches or books anything by itself: a person presses Use (or edits it, or ignores it).
 *  - An entry with the same amount (money in for a deposit, money out for a payment) within 10 days, not matched to
 *    another line: High when it is the only one within 3 days; Medium otherwise.
 *  - For money out with no entry: the category used before for a line starting with the same word (from lines added to
 *    the books earlier): Medium when used two or more times, Low once.
 */
export type Suggestion = { kind: "entry"; entryId: number; confidence: "High" | "Medium"; reason: string } | { kind: "category"; category: string; confidence: "Medium" | "Low"; reason: string };

export async function suggestionsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMatchSuggestions")) === "on";
}

const IN = ["income", "deposit", "cancellation_fee"];
const firstWord = (d: string) => (d.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const daysApart = (a: string, b: string) => Math.round(Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

export async function suggestFor(lines: { id: number; lineDate: string; description: string; amountCents: number }[]): Promise<Map<number, Suggestion>> {
  const out = new Map<number, Suggestion>();
  if (!lines.length) return out;
  const used = new Set<number>();
  const pastCats = new Map<string, Map<string, number>>();
  for (const l of await db.select({ ids: schema.bookBankLines.matchedEntryIds, status: schema.bookBankLines.status, description: schema.bookBankLines.description, note: schema.bookBankLines.matchNote }).from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "matched"))) {
    for (const x of l.ids ?? []) used.add(x);
    const m = (l.note ?? "").match(/^Added to the books as number \d+ \((.+)\)$/);
    const w = firstWord(l.description);
    if (m && w) {
      const c = pastCats.get(w) ?? new Map<string, number>();
      c.set(m[1], (c.get(m[1]) ?? 0) + 1);
      pastCats.set(w, c);
    }
  }
  const dates = lines.map((l) => l.lineDate).sort();
  const entries = await db
    .select({ id: schema.bookEntries.id, date: schema.bookEntries.entryDate, kind: schema.bookEntries.kind, cents: schema.bookEntries.amountCents })
    .from(schema.bookEntries)
    .where(and(gte(schema.bookEntries.entryDate, addDaysISO(dates[0], -10)), lte(schema.bookEntries.entryDate, addDaysISO(dates[dates.length - 1], 10))));
  const taken = new Set<number>();
  for (const l of lines) {
    const moneyIn = l.amountCents > 0;
    const c = entries.filter((e) => !used.has(e.id) && !taken.has(e.id) && e.cents === Math.abs(l.amountCents) && IN.includes(e.kind) === moneyIn && daysApart(e.date, l.lineDate) <= 10).sort((a, b) => daysApart(a.date, l.lineDate) - daysApart(b.date, l.lineDate));
    if (c.length) {
      const near = c.filter((e) => daysApart(e.date, l.lineDate) <= 3);
      const best = c[0];
      const d = daysApart(best.date, l.lineDate);
      taken.add(best.id);
      out.set(l.id, { kind: "entry", entryId: best.id, confidence: near.length === 1 ? "High" : "Medium", reason: `Same amount, ${d === 0 ? "same day" : `${d} day${d === 1 ? "" : "s"} apart`}${c.length > 1 ? `; ${c.length} entries could fit` : ""}` });
      continue;
    }
    if (!moneyIn) {
      const cats = pastCats.get(firstWord(l.description));
      if (cats?.size) {
        const [cat, n] = [...cats.entries()].sort((a, b) => b[1] - a[1])[0];
        out.set(l.id, { kind: "category", category: cat, confidence: n >= 2 ? "Medium" : "Low", reason: `Used ${n} time${n === 1 ? "" : "s"} before for lines starting "${l.description.trim().split(/\s+/)[0]}"` });
      }
    }
  }
  return out;
}
