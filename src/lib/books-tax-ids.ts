import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit } from "@/lib/books";

/**
 * Q13 (built, Abraham's choice): tax ID numbers (the business EIN, a contractor's or vendor's number from their W-9).
 * Books Options "Tax ID Numbers": empty (today) kept with the accountant, nothing stored here (Books Records still refuse
 * them); "stored": the Owner can keep them here. Stored encrypted (AES-256-GCM, the same helper as the API keys page),
 * never in plain text; lists show only the last 4 digits; showing the whole number is Owner only and every view is in
 * the Activity log. A number is retired, never deleted.
 */
const KIND = "tax_id";
export const TAX_ID_TYPES = { ein: "Employer Number", ssn: "Social Security Number", itin: "Individual Taxpayer Number" } as const;
export type TaxIdType = keyof typeof TAX_ID_TYPES;

export async function taxIdsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksTaxIds")) === "stored";
}

/** 9 digits; EIN 12-3456789, SSN and ITIN 123-45-6789 (ITIN starts with 9). null when it is not one. */
export function cleanTaxId(type: string, raw: string): string | null {
  const d = String(raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{9}$/.test(d) || /^0{9}$/.test(d)) return null;
  if (type === "itin" && d[0] !== "9") return null;
  if (!(type in TAX_ID_TYPES)) return null;
  return d;
}

export const maskTaxId = (type: string, last4: string) => (type === "ein" ? `••-•••${last4}` : `•••-••-${last4}`);

async function assertOwner() {
  const me = await (await import("@/lib/auth")).currentStaff();
  if (me?.role !== "owner") throw new BooksError("Only the Owner can see or change tax ID numbers.");
  return me;
}

export async function addTaxId(o: { name: string; type: string; number: string; userId: number | null }) {
  if (!(await taxIdsOn())) throw new BooksError("Tax ID numbers are kept with the accountant. Books Options, Tax ID Numbers, can allow keeping them here.");
  await assertOwner();
  const name = o.name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) throw new BooksError("Whose number is it? Write the business or the person's name.");
  const n = cleanTaxId(o.type, o.number);
  if (!n) throw new BooksError("Enter the 9 digits, like 12-3456789 for an employer number or 123-45-6789 for a social security or individual taxpayer number.");
  const { encryptValue } = await import("@/lib/api-keys");
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: KIND, title: name, details: { type: o.type, enc: encryptValue(n), last4: n.slice(-4) }, status: "open" })
    .returning();
  await bookAudit(o.userId, "tax_id_added", "book_record", r.id, { name, type: o.type, last4: n.slice(-4) });
  return r;
}

export async function listTaxIds() {
  const rows = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND));
  return rows.map((r) => ({ id: r.id, name: r.title, type: r.details.type, typeLabel: TAX_ID_TYPES[r.details.type as TaxIdType] ?? "", masked: maskTaxId(r.details.type, r.details.last4), retired: r.status === "void" }));
}

/** The whole number, for the Owner; every view is logged. */
export async function showTaxId(id: number, userId: number | null): Promise<string> {
  await assertOwner();
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, KIND), eq(schema.bookRecords.id, id)));
  if (!r) throw new BooksError("Not found.");
  const { decryptValue } = await import("@/lib/api-keys");
  const n = decryptValue(r.details.enc);
  await bookAudit(userId, "tax_id_viewed", "book_record", r.id, { name: r.title, last4: r.details.last4 });
  return r.details.type === "ein" ? `${n.slice(0, 2)}-${n.slice(2)}` : `${n.slice(0, 3)}-${n.slice(3, 5)}-${n.slice(5)}`;
}

export async function retireTaxId(id: number, userId: number | null) {
  await assertOwner();
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, KIND), eq(schema.bookRecords.id, id)));
  if (!r) throw new BooksError("Not found.");
  if (r.status === "void") return r;
  await db.update(schema.bookRecords).set({ status: "void" }).where(eq(schema.bookRecords.id, r.id));
  await bookAudit(userId, "tax_id_retired", "book_record", r.id, { before: { status: r.status }, after: { status: "void" }, name: r.title });
  return r;
}
