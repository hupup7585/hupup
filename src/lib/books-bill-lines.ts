import { isDbId } from "@/lib/db-id";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, assertNoCardNumber, bookAudit, parseMoney } from "@/lib/books";

/**
 * Books Spec P2-37 (Abraham, Dec 3, 2026): a bill's lines (what was bought, each amount, the sales tax on the bill)
 * and the purchase order it fills. Books Options, "Bill Lines": "" (today) a bill is one amount; "on": each open bill
 * on Bookkeeping, Bills can have its lines and a purchase order number. The lines must add up to the bill's amount
 * (nothing in the books changes: the bill and its payments stay as they are). A purchase order number must be one in
 * Books Records; its amount is shown next to the bill so a difference is seen. Kept in Books Records (kind
 * bill_lines), one per bill. Part payments, credits and the balance are the Bills tab's as today.
 */
const KIND = "bill_lines";
export type BillLine = { description: string; cents: number };
export type BillDetail = { id: number; billId: number; lines: BillLine[]; taxCents: number; poNumber: string | null; poCents: number | null };

export async function billLinesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksBillLines")) === "on";
}

/** One line per row: "Description, amount" (the last comma starts the amount). */
export function parseLines(text: string): BillLine[] {
  const out: BillLine[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const row = raw.trim();
    if (!row) continue;
    const at = row.lastIndexOf(",");
    const description = at > 0 ? row.slice(0, at).trim() : "";
    const cents = at > 0 ? parseMoney(row.slice(at + 1)) : null;
    if (!description || cents === null || cents <= 0) throw new BooksError(`Line ${i + 1}: write it like "Stakes, 120.00".`);
    out.push({ description: description.slice(0, 200), cents });
  }
  if (out.length > 50) throw new BooksError("A bill can have at most 50 lines.");
  return out;
}

const fromRecord = (r: typeof schema.bookRecords.$inferSelect): BillDetail => ({
  id: r.id,
  billId: Number(r.details.billId),
  lines: JSON.parse(r.details.lines || "[]") as BillLine[],
  taxCents: Number(r.details.taxCents || 0),
  poNumber: r.details.poNumber || null,
  poCents: r.details.poCents ? Number(r.details.poCents) : null,
});

export async function billDetails(billIds: number[]): Promise<Map<number, BillDetail>> {
  if (!billIds.length) return new Map();
  const want = new Set(billIds);
  const rows = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND));
  return new Map(rows.map(fromRecord).filter((d) => want.has(d.billId)).map((d) => [d.billId, d]));
}

export async function saveBillLines(input: { billId: number; linesText: string; tax?: string; poNumber?: string }, userId: number | null): Promise<BillDetail> {
  if (!isDbId(input.billId)) throw new BooksError("That bill was not found, or it is voided."); // deep audit: a crafted id never reaches the database
  const [b] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.id, input.billId));
  if (!b || b.status === "void") throw new BooksError("That bill was not found, or it is voided.");
  const lines = parseLines(input.linesText);
  const taxCents = input.tax?.trim() ? parseMoney(input.tax) : 0;
  if (taxCents === null || taxCents < 0) throw new BooksError("Write the sales tax on the bill as an amount, or leave it empty.");
  assertNoCardNumber(...lines.map((l) => l.description), input.poNumber);
  const total = lines.reduce((t, l) => t + l.cents, 0) + taxCents;
  if (lines.length && total !== b.amountCents) throw new BooksError(`The lines and tax add up to ${(total / 100).toFixed(2)}; the bill is ${(b.amountCents / 100).toFixed(2)}. Fix a line or the tax.`);
  const po = (input.poNumber ?? "").trim();
  let poCents: number | null = null;
  if (po) {
    const pos = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, "purchase_order"));
    const found = pos.find((r) => (r.details.number ?? "").trim().toLowerCase() === po.toLowerCase());
    if (!found) throw new BooksError(`There is no purchase order number ${po} in Books Records.`);
    poCents = found.amountCents;
  }
  const details: Record<string, string> = { billId: String(b.id), lines: JSON.stringify(lines), taxCents: String(taxCents) };
  if (po) details.poNumber = po;
  if (poCents !== null) details.poCents = String(poCents);
  const existing = (await billDetails([b.id])).get(b.id);
  if (existing) await db.update(schema.bookRecords).set({ details, amountCents: b.amountCents }).where(and(eq(schema.bookRecords.id, existing.id), eq(schema.bookRecords.kind, KIND)));
  else await db.insert(schema.bookRecords).values({ kind: KIND, title: `Bill ${b.id} lines`, details, amountCents: b.amountCents, createdBy: userId });
  await bookAudit(userId, "bill_lines_saved", "book_bill", b.id, { lines: lines.length, taxCents, poNumber: po || null });
  return (await billDetails([b.id])).get(b.id)!;
}
