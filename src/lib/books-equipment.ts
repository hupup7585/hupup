import { isDbId } from "@/lib/db-id";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, isLocked } from "@/lib/books";

/** Books deep check B-44 (Dec 3, 2026): equipment sold (for an amount) or thrown away (0), once, in an open month. */
export async function disposeEquipment(id: number, disposedOn: string, cents: number, note: string | null, userId: number | null) {
  if (!isDbId(id)) throw new BooksError("Equipment not found."); // deep audit: a crafted id never reaches the database
  const [q] = await db.select().from(schema.bookEquipment).where(eq(schema.bookEquipment.id, id));
  if (!q) throw new BooksError("Equipment not found.");
  if (q.disposedOn) throw new BooksError(`Already marked sold or thrown away on ${q.disposedOn}.`);
  if (disposedOn < q.purchaseDate) throw new BooksError("The date is before it was bought.");
  if (await isLocked(disposedOn)) throw new BooksError(`${disposedOn.slice(0, 7)} is locked. Use a date in an open month.`);
  if (!Number.isInteger(cents) || cents < 0) throw new BooksError("Check the amount.");
  const [row] = await db.update(schema.bookEquipment).set({ disposedOn, disposedCents: cents, disposalNote: note }).where(and(eq(schema.bookEquipment.id, id), isNull(schema.bookEquipment.disposedOn))).returning();
  if (!row) throw new BooksError("Already marked sold or thrown away.");
  await bookAudit(userId, "equipment_disposed", "book_equipment", id, { disposedOn, disposedCents: cents, note });
  return row;
}

/**
 * Books Spec P4-1, P4-19 (Dec 3, 2026): a piece of equipment's details. The asset tag, category, serial number,
 * condition and location can change any time. The in-service date and salvage value change depreciation, so they are
 * kept only while the purchase month is open, the in-service date is not before the purchase, and salvage is at most
 * the cost of one.
 */
export const CONDITIONS = ["New", "Good", "Fair", "Needs Repair", "Out of Service"] as const;

/** The condition choices: Books Options "Equipment Conditions" (one per line), or the five above when empty. */
export async function conditionList(): Promise<string[]> {
  const { parseLabelList } = await import("@/lib/books-list-parse");
  const own = parseLabelList(await (await import("@/lib/books-options")).booksOptionNow("booksEquipmentConditions")).list;
  return own.length ? own : [...CONDITIONS];
}

export async function setEquipmentDetails(
  id: number,
  input: { assetTag?: string; category?: string; serial?: string; condition?: string; location?: string; inServiceDate?: string; salvageCents?: number | null },
  userId: number | null,
) {
  if (!isDbId(id)) throw new BooksError("Equipment not found."); // deep audit: a crafted id never reaches the database
  const [q] = await db.select().from(schema.bookEquipment).where(eq(schema.bookEquipment.id, id));
  if (!q) throw new BooksError("Equipment not found.");
  const t = (v: string | undefined) => (v ?? "").trim().slice(0, 120) || null;
  const condition = t(input.condition);
  // a condition already saved stays allowed after the list changes
  if (condition && condition !== q.condition && !(await conditionList()).includes(condition)) throw new BooksError("Choose the condition from the list.");
  const inService = t(input.inServiceDate);
  if (inService && !/^\d{4}-\d{2}-\d{2}$/.test(inService)) throw new BooksError("Choose the in-service date.");
  if (inService && inService < q.purchaseDate) throw new BooksError("The in-service date can't be before the purchase date.");
  const salvage = input.salvageCents ?? null;
  if (salvage !== null && (!Number.isInteger(salvage) || salvage < 0 || salvage > q.costCents)) throw new BooksError("The salvage value is at most the cost of one.");
  const { assertNoCardNumber } = await import("@/lib/books");
  assertNoCardNumber(input.assetTag, input.serial, input.location, input.category);
  const moneyChange = inService !== q.inServiceDate || salvage !== q.salvageCents;
  if (moneyChange && (await isLocked(q.purchaseDate))) throw new BooksError(`${q.purchaseDate.slice(0, 7)} is locked, so the in-service date and salvage value stay as they are.`);
  const set = { assetTag: t(input.assetTag), category: t(input.category), serial: t(input.serial), condition, location: t(input.location), inServiceDate: inService, salvageCents: salvage };
  const [row] = await db.update(schema.bookEquipment).set(set).where(eq(schema.bookEquipment.id, id)).returning();
  await bookAudit(userId, "equipment_details_set", "book_equipment", id, { before: { inServiceDate: q.inServiceDate, salvageCents: q.salvageCents }, after: set });
  return row;
}
