import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/**
 * Books Spec (Abraham, Dec 3, 2026) P5-12, P5-27: the Books check. Books Options, "Books Check": "" (today) not shown;
 * "on": Overview lists what looks wrong, each to look at (nothing is changed, merged or deleted):
 *  - possible duplicate payments (same type, amount and payer or booking within 2 days), invoices (same customer and
 *    amount within 7 days) and bills (same vendor and amount within 7 days);
 *  - journal entries whose debits and credits are not equal (should never happen);
 *  - expenses with no category; ledger entries for a booking that is not in the bookings any more (Dec 3 audit);
 *  - unusual refunds (over the booking's money paid) and unusual expenses (over 3 times the category's average of the
 *    last 12 months, and at least $100).
 * Missing receipts and overdue invoices are already on Overview (Missing Receipts, Reminders).
 */
export async function healthOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksHealthCheck")) === "on";
}

export type HealthItem = { kind: string; label: string; date: string; cents: number | null; ref: string };
const dayN = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86_400_000;
const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export async function booksCheck(today: string): Promise<HealthItem[]> {
  const out: HealthItem[] = [];
  // Books deep audit (rule R2): the numbers are Books Options fields; empty keeps 2 days, 7 days, 3 times and 100.00
  const { parseDays, parseUnusualExpense } = await import("@/lib/books-list-parse");
  const { booksOptionNow } = await import("@/lib/books-options");
  const payDays = parseDays(await booksOptionNow("booksDuplicatePayDays"), 0, 30).days ?? 2;
  const dupDays = await (await import("@/lib/books-bill-checks")).duplicateDays();
  const unusual = parseUnusualExpense(await booksOptionNow("booksUnusualExpense"));
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  const entries = await db.select().from(schema.bookEntries).where(gte(schema.bookEntries.entryDate, since));
  const corrected = new Set(entries.map((e) => e.correctsId).filter((x): x is number => x != null));
  const live = entries.filter((e) => !e.correctsId && !corrected.has(e.id));

  const income = live.filter((e) => ["income", "deposit"].includes(e.kind)).sort((a, b) => a.id - b.id);
  const seen = new Set<number>();
  for (const a of income) {
    if (seen.has(a.id)) continue;
    const who = a.orderId ? `o${a.orderId}` : norm(a.party);
    if (!who) continue;
    const b = income.find((x) => x.id > a.id && !seen.has(x.id) && x.kind === a.kind && x.amountCents === a.amountCents && (x.orderId ? `o${x.orderId}` : norm(x.party)) === who && Math.abs(dayN(x.entryDate) - dayN(a.entryDate)) <= payDays);
    if (b) {
      seen.add(b.id);
      out.push({ kind: "duplicate_payment", label: `Possible duplicate payment: entries number ${a.id} and ${b.id}`, date: b.entryDate, cents: b.amountCents, ref: `/admin/bookkeeping?tab=ledger&from=${a.entryDate}&to=${b.entryDate}` });
    }
  }

  const inv = (await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "invoice"), ne(schema.bookInvoices.status, "void"), gte(schema.bookInvoices.issueDate, since)))).sort((a, b) => a.id - b.id);
  for (const a of inv) {
    const b = inv.find((x) => x.id > a.id && x.amountCents === a.amountCents && norm(x.customerName) === norm(a.customerName) && Math.abs(dayN(x.issueDate) - dayN(a.issueDate)) <= dupDays);
    if (b) out.push({ kind: "duplicate_invoice", label: `Possible duplicate invoice: number ${a.id} and ${b.id} (${b.customerName})`, date: b.issueDate, cents: b.amountCents, ref: `/admin/bookkeeping?tab=invoices` });
  }

  const bills = (await db.select().from(schema.bookBills).where(and(ne(schema.bookBills.status, "void"), gte(schema.bookBills.billDate, since)))).sort((a, b) => a.id - b.id);
  for (const a of bills) {
    const b = bills.find((x) => x.id > a.id && x.amountCents === a.amountCents && norm(x.vendor) === norm(a.vendor) && Math.abs(dayN(x.billDate) - dayN(a.billDate)) <= dupDays);
    if (b) out.push({ kind: "duplicate_bill", label: `Possible duplicate bill: number ${a.id} and ${b.id} (${b.vendor})`, date: b.billDate, cents: b.amountCents, ref: `/admin/bookkeeping?tab=bills` });
  }

  const unbalanced = (await db.execute(sql`SELECT e.id, e.entry_date, SUM(l.debit_cents)::int AS dr, SUM(l.credit_cents)::int AS cr FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id GROUP BY e.id, e.entry_date HAVING SUM(l.debit_cents) <> SUM(l.credit_cents)`)).rows as { id: number; entry_date: string; dr: number; cr: number }[];
  for (const u of unbalanced) out.push({ kind: "unbalanced", label: `Journal entry number ${u.id} does not balance (debits ${(u.dr / 100).toFixed(2)}, credits ${(u.cr / 100).toFixed(2)})`, date: String(u.entry_date).slice(0, 10), cents: Number(u.dr) - Number(u.cr), ref: `/admin/bookkeeping?tab=gl` });

  // Books audit (Dec 3, 2026; from Main's data dictionary): book_entries.order_id has no foreign key on purpose (the
  // ledger is the permanent record and is never cascaded away), so a row can point at a booking that no longer exists
  // (only by hand in the database: no code deletes orders). Listed to look at; nothing is changed.
  const linkedIds = [...new Set(live.map((e) => e.orderId).filter((x): x is number => x != null))];
  if (linkedIds.length) {
    const have = new Set((await db.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.id, linkedIds))).map((o) => o.id));
    for (const e of live.filter((x) => x.orderId != null && !have.has(x.orderId)))
      out.push({ kind: "missing_booking", label: `Entry number ${e.id} is for booking ${orderNumber(e.orderId!)}, which is not in the bookings any more`, date: e.entryDate, cents: e.amountCents, ref: `/admin/bookkeeping?tab=ledger&from=${e.entryDate}&to=${e.entryDate}` });
  }

  for (const e of live.filter((x) => x.kind === "expense" && !(x.category ?? "").trim())) out.push({ kind: "uncategorized", label: `Expense number ${e.id} has no category (${e.party ?? "no payee"})`, date: e.entryDate, cents: e.amountCents, ref: `/admin/bookkeeping?tab=expenses` });

  const refunds = live.filter((e) => e.kind === "refund" && e.orderId);
  if (refunds.length) {
    const ids = [...new Set(refunds.map((r) => r.orderId!))];
    const paid = new Map((await db.select({ id: schema.orders.id, paid: schema.orders.paidCents }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o.paid]));
    const booked = new Map<number, number>();
    for (const e of entries.filter((x) => x.orderId && ids.includes(x.orderId) && ["income", "deposit", "cancellation_fee"].includes(x.kind))) booked.set(e.orderId!, (booked.get(e.orderId!) ?? 0) + e.amountCents);
    const refunded = new Map<number, number>();
    for (const r of refunds) refunded.set(r.orderId!, (refunded.get(r.orderId!) ?? 0) + r.amountCents);
    for (const [id, cents] of refunded) {
      const max = Math.max(paid.get(id) ?? 0, booked.get(id) ?? 0);
      if (cents > max) out.push({ kind: "unusual_refund", label: `Refunds on booking ${orderNumber(id)} (${(cents / 100).toFixed(2)}) are more than the money paid (${(max / 100).toFixed(2)})`, date: refunds.filter((r) => r.orderId === id).map((r) => r.entryDate).sort().at(-1)!, cents, ref: `/admin/bookkeeping?tab=refunds` });
    }
  }

  const yearAgo = new Date(Date.parse(`${today}T12:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const recentFrom = new Date(Date.parse(`${today}T12:00:00Z`) - 60 * 86_400_000).toISOString().slice(0, 10);
  const byCat = new Map<string, number[]>();
  for (const e of live.filter((x) => x.kind === "expense" && x.entryDate >= yearAgo && (x.category ?? "").trim())) byCat.set(norm(e.category), [...(byCat.get(norm(e.category)) ?? []), e.amountCents]);
  for (const e of live.filter((x) => x.kind === "expense" && x.entryDate >= recentFrom && (x.category ?? "").trim())) {
    const all = byCat.get(norm(e.category)) ?? [];
    if (all.length < 4) continue;
    const avg = (all.reduce((t, c) => t + c, 0) - e.amountCents) / (all.length - 1);
    if (e.amountCents >= unusual.minCents && e.amountCents > unusual.times * avg) out.push({ kind: "unusual_expense", label: `Expense number ${e.id} (${e.category}) is over ${unusual.times} times the usual (${(avg / 100).toFixed(2)} on average)`, date: e.entryDate, cents: e.amountCents, ref: `/admin/bookkeeping?tab=expenses` });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
