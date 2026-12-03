import { and, eq, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, isLocked } from "@/lib/books";

/**
 * Q15 (built, Abraham's choice; ask the accountant how it posts): a credit from a supplier taken off the bill it belongs
 * to. Books Options "Supplier Credits on Bills": empty (today) recorded by hand the way the accountant says; "on": each
 * open bill on the Bills tab has an Add Credit box (amount, date, note). The credit lowers what is still owed on that
 * bill everywhere bills are counted (money you owe, the balance sheet, aging, the forecast). No money moves and no
 * expense entry is made; the bill keeps its full amount. Kept in Books Records (kind bill_credit) and the Activity log.
 */
const KIND = "bill_credit";

export async function billCreditsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksSupplierCredits")) === "on";
}

/** Credits per bill (dated by asOf when given). Credits already made always count, even if the option is turned off. */
export async function creditsByBill(billIds: number[], asOf?: string): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  if (!billIds.length) return m;
  const rows = await db
    .select({ details: schema.bookRecords.details, cents: schema.bookRecords.amountCents, status: schema.bookRecords.status })
    .from(schema.bookRecords)
    .where(and(eq(schema.bookRecords.kind, KIND), ...(asOf ? [lte(schema.bookRecords.startsOn, asOf)] : [])));
  const want = new Set(billIds);
  for (const r of rows) {
    const id = Number(r.details.billId);
    if (r.status === "void" || !want.has(id)) continue;
    m.set(id, (m.get(id) ?? 0) + (r.cents ?? 0));
  }
  return m;
}

export async function addBillCredit(o: { billId: number; cents: number; date: string; note: string; userId: number | null }) {
  if (!(await billCreditsOn())) throw new BooksError("Supplier credits are off. Books Options, Supplier Credits on Bills, turns them on.");
  const [b] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.id, o.billId));
  if (!b) throw new BooksError("Bill not found.");
  if (b.status === "void") throw new BooksError("This bill was voided. A credit can't be added to it.");
  if (!(o.cents > 0)) throw new BooksError("Enter the credit amount, for example 25.00.");
  if (await isLocked(o.date)) throw new BooksError(`${o.date.slice(0, 7)} is locked. Date the credit in an open month.`);
  const { openBills } = await import("@/lib/books");
  const left = (await openBills()).find((x) => x.id === b.id)?.balanceCents ?? 0;
  if (o.cents > left) throw new BooksError(left > 0 ? `That is more than the ${(left / 100).toFixed(2)} still owed on this bill.` : "Nothing is owed on this bill.");
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: KIND, title: `Credit from ${b.vendor} on bill ${b.id}`, details: { billId: String(b.id), note: o.note.slice(0, 200) }, amountCents: o.cents, startsOn: o.date, status: "open" })
    .returning();
  await bookAudit(o.userId, "bill_credit_added", "book_bill", b.id, { before: { stillOwedCents: left }, after: { stillOwedCents: left - o.cents }, creditCents: o.cents, date: o.date, recordId: r.id });
  return r;
}

export async function creditsForBills(billIds: number[]) {
  if (!billIds.length) return [];
  const rows = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND));
  const want = new Set(billIds.map(String));
  return rows.filter((r) => want.has(r.details.billId));
}
