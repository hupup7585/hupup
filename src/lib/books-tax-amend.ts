import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P2-31, P2-34: more on each filed sales tax return. Books Options, "Sales Tax Filing
 * Details": "" (today) as now (date, confirmation, amount, who); "on": a filed period also takes who prepared and who
 * reviewed it and a proof file (the confirmation page), and an amended return is recorded next to the original (date,
 * reason, confirmation, the change in tax), never replacing or deleting it. Kept in book_records (kinds tax_proof and
 * amended_return). Nothing is filed or paid from here: an extra payment for an amended return is entered as usual.
 */
export async function taxDetailsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksTaxFilingDetails")) === "on";
}

async function filed(period: string) {
  const [f] = await db.select().from(schema.bookTaxFilings).where(eq(schema.bookTaxFilings.periodLabel, period));
  if (!f) throw new BooksError(`${period} is not marked filed yet.`);
  return f;
}

export async function addFilingProof(input: { period: string; preparedBy: string; reviewedBy: string; fileId: number | null; userId: number | null }) {
  await filed(input.period);
  if (!input.preparedBy.trim()) throw new BooksError("Enter who prepared the return.");
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: "tax_proof", title: input.period, details: { preparedBy: input.preparedBy.trim().slice(0, 100), reviewedBy: input.reviewedBy.trim().slice(0, 100) }, fileId: input.fileId, createdBy: input.userId, status: "closed" })
    .returning();
  await bookAudit(input.userId, "tax_proof_added", "book_record", r.id, { period: input.period });
  return r;
}

export async function addAmendedReturn(input: { period: string; filedOn: string; reason: string; confirmation: string; changeCents: number; fileId: number | null; userId: number | null }) {
  const f = await filed(input.period);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.filedOn) || input.filedOn < f.filedOn) throw new BooksError("Enter the date the amended return was filed (on or after the original).");
  if (!input.reason.trim()) throw new BooksError("Write why the return was amended.");
  if (!Number.isInteger(input.changeCents)) throw new BooksError("Enter the change in tax (minus for less).");
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: "amended_return", title: input.period, startsOn: input.filedOn, amountCents: input.changeCents, details: { reason: input.reason.trim().slice(0, 300), confirmation: input.confirmation.trim().slice(0, 80), originalFiledOn: f.filedOn, originalAmountCents: String(f.amountCents) }, fileId: input.fileId, createdBy: input.userId, status: "closed" })
    .returning();
  await bookAudit(input.userId, "tax_amended", "book_record", r.id, { period: input.period, changeCents: input.changeCents });
  return r;
}

export async function filingExtras(period: string) {
  const rows = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.title, period))).orderBy(desc(schema.bookRecords.id));
  return { proofs: rows.filter((r) => r.kind === "tax_proof"), amended: rows.filter((r) => r.kind === "amended_return").reverse() };
}
