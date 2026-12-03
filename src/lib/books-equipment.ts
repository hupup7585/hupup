import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, isLocked } from "@/lib/books";

/** Books deep check B-44 (Dec 3, 2026): equipment sold (for an amount) or thrown away (0), once, in an open month. */
export async function disposeEquipment(id: number, disposedOn: string, cents: number, note: string | null, userId: number | null) {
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
