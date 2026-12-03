import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit, parseMoney } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026) P2-38 to P2-40: checks on bills. Each its own Books Options choice:
 *  - "Duplicate Bill Check": "" (today) none; "warn": a bill with the same vendor and amount dated within 7 days of
 *    another (not voided) is stopped until the person ticks "This is a different bill".
 *  - "Bills Needing the Owner's OK": empty (today) none; an amount: a bill at or above it can be paid only after the
 *    Owner approves it. The approval card shows the vendor, amount, due date, the bill's file and the vendor's earlier
 *    bills. The approval is kept in the audit log (who and when). Nothing is ever paid by itself.
 */
export async function duplicateCheckOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksDuplicateBills")) === "warn";
}

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

/** Books deep audit (rule R2): how many days apart counts as a possible duplicate bill or invoice. Empty: 7. */
export async function duplicateDays(): Promise<number> {
  const { parseDays } = await import("@/lib/books-list-parse");
  return parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksDuplicateDays"), 1, 60).days ?? 7;
}

export async function findDuplicateBill(vendor: string, amountCents: number, billDate: string) {
  const days = await duplicateDays();
  const rows = await db
    .select()
    .from(schema.bookBills)
    .where(and(ne(schema.bookBills.status, "void"), eq(schema.bookBills.amountCents, amountCents), sql`abs(${schema.bookBills.billDate} - ${billDate}::date) <= ${days}`));
  return rows.find((b) => norm(b.vendor) === norm(vendor)) ?? null;
}

export async function assertNotDuplicate(vendor: string, amountCents: number, billDate: string, differentTicked: boolean) {
  if (differentTicked || !(await duplicateCheckOn())) return;
  const d = await findDuplicateBill(vendor, amountCents, billDate);
  if (d) throw new BooksError(`This looks like bill number ${d.id} (${d.vendor}, ${(d.amountCents / 100).toFixed(2)}, ${d.billDate}). If it is a different bill, tick "This is a different bill" and save again.`);
}

export async function approvalOverCents(): Promise<number | null> {
  const v = (await (await import("@/lib/books-options")).booksOptionNow("booksBillApprovalOver")).trim();
  if (!v) return null;
  const c = parseMoney(v);
  return c !== null && c > 0 ? c : null;
}

export async function billApproved(billId: number): Promise<boolean> {
  const [r] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "books.bill_approved"), eq(schema.auditLog.entityId, String(billId)))).limit(1);
  return !!r;
}

export async function needsApproval(b: { id: number; amountCents: number; status: string }): Promise<boolean> {
  const over = await approvalOverCents();
  return over !== null && b.status === "open" && b.amountCents >= over && !(await billApproved(b.id));
}

export async function assertBillPayable(b: { id: number; amountCents: number; status: string }) {
  if (await needsApproval(b)) throw new BooksError(`Bill number ${b.id} needs the Owner's OK before it is paid.`);
}

export async function approveBill(billId: number, staff: { role: string; userId: number | null }) {
  if (staff.role !== "owner") throw new BooksError("Only the Owner approves bills.");
  const [b] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.id, billId));
  if (!b || b.status !== "open") throw new BooksError("That bill was not found, or it is voided.");
  if (await billApproved(billId)) throw new BooksError("That bill is already approved.");
  await bookAudit(staff.userId, "bill_approved", "book_bill", billId, { vendor: b.vendor, amountCents: b.amountCents, dueDate: b.dueDate });
}

/** Bills waiting for the Owner's OK, each with the vendor's earlier bills (P2-40). */
export async function billsWaiting() {
  const over = await approvalOverCents();
  if (over === null) return [];
  const open = await db.select().from(schema.bookBills).where(and(eq(schema.bookBills.status, "open"), sql`${schema.bookBills.amountCents} >= ${over}`)).orderBy(schema.bookBills.dueDate);
  const out = [];
  for (const b of open) {
    if (await billApproved(b.id)) continue;
    const paid = Number(((await db.execute(sql`SELECT COALESCE(SUM(amount_cents), 0)::int AS c FROM book_entries WHERE bill_id = ${b.id}`)).rows[0] as { c: number }).c);
    if (paid >= b.amountCents) continue;
    const earlier = (await db.select().from(schema.bookBills).where(and(ne(schema.bookBills.id, b.id), ne(schema.bookBills.status, "void"))).orderBy(desc(schema.bookBills.billDate))).filter((x) => norm(x.vendor) === norm(b.vendor));
    out.push({ bill: b, earlierCount: earlier.length, lastEarlier: earlier[0] ?? null });
  }
  return out;
}
