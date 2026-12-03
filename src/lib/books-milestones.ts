import { isDbId } from "@/lib/db-id";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, assertNoCardNumber, bookAudit, parseMoney } from "@/lib/books";

/**
 * Books Spec P2-12 (Abraham, Dec 3, 2026): milestone payments on one invoice (for example a deposit by one date and the
 * rest by the event). Books Options, "Payment Milestones": "" (today) an invoice has one due date; "on": an issued
 * invoice can have a schedule of dates and amounts, shown in Admin only (the customer's invoice is unchanged, so no
 * new customer wording). The amounts must add up to the invoice total. Payments and credit notes already on the
 * invoice fill the milestones in date order; a milestone past its date and not filled shows on Overview reminders.
 * Nothing is charged, sent or booked. Kept in Books Records (kind milestones), one per invoice. Credit memos and
 * customer credits are the existing credit notes and overpayment credits.
 */
const KIND = "milestones";
export type Milestone = { due: string; cents: number; label: string };
export type MilestoneState = Milestone & { filledCents: number; state: "paid" | "part" | "due" | "late" };

export async function milestonesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMilestones")) === "on";
}

const isoOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;

/** One per row: "2027-05-01, 150.00, Deposit" (the name is optional); "rest" as the amount takes what is left. */
export function parseMilestones(text: string, totalCents: number): Milestone[] {
  const out: Milestone[] = [];
  let restAt = -1;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const row = raw.trim();
    if (!row) continue;
    const [due = "", amount = "", ...name] = row.split(",").map((p) => p.trim());
    if (!isoOk(due)) throw new BooksError(`Line ${i + 1}: write the date like 2027-05-01.`);
    let cents: number | null;
    if (/^rest$/i.test(amount)) {
      if (restAt >= 0) throw new BooksError("Only one line can be \"rest\".");
      restAt = out.length;
      cents = 0;
    } else {
      cents = parseMoney(amount);
      if (cents === null || cents <= 0) throw new BooksError(`Line ${i + 1}: write it like "2027-05-01, 150.00, Deposit".`);
    }
    out.push({ due, cents, label: name.join(", ").slice(0, 80) });
  }
  if (out.length > 12) throw new BooksError("At most 12 milestones.");
  if (out.length < 2) throw new BooksError("A schedule needs at least two dates (one date is the invoice's due date).");
  const sum = out.reduce((t, m) => t + m.cents, 0);
  if (restAt >= 0) {
    if (sum >= totalCents) throw new BooksError(`The other lines already add up to ${(sum / 100).toFixed(2)}; the invoice is ${(totalCents / 100).toFixed(2)}.`);
    out[restAt].cents = totalCents - sum;
  } else if (sum !== totalCents) throw new BooksError(`The milestones add up to ${(sum / 100).toFixed(2)}; the invoice is ${(totalCents / 100).toFixed(2)}. Fix an amount or write "rest".`);
  for (let i = 1; i < out.length; i++) if (out[i].due < out[i - 1].due) throw new BooksError("Write the dates in order, the earliest first.");
  return out;
}

/** How far a saved schedule is from the invoice total now (0 = adds up; an empty schedule is 0). */
export function scheduleGap(list: Milestone[], totalCents: number): number {
  return list.length ? totalCents - list.reduce((t, m) => t + m.cents, 0) : 0;
}

/** What is filled: money in (payments less refunds plus credit notes) fills the milestones in date order. */
export function milestoneStates(list: Milestone[], inCents: number, today: string): MilestoneState[] {
  let left = Math.max(0, inCents);
  return list.map((m) => {
    const filledCents = Math.min(left, m.cents);
    left -= filledCents;
    const state = filledCents >= m.cents ? "paid" : m.due < today ? "late" : filledCents > 0 ? "part" : "due";
    return { ...m, filledCents, state };
  });
}

async function recordFor(invoiceId: number) {
  const rows = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND));
  return rows.find((r) => Number(r.details.invoiceId) === invoiceId) ?? null;
}

export async function milestonesFor(invoiceId: number): Promise<Milestone[] | null> {
  const r = await recordFor(invoiceId);
  return r ? (JSON.parse(r.details.list || "[]") as Milestone[]) : null;
}

/** Save (or clear, with empty text) an issued invoice's schedule. */
export async function saveMilestones(invoiceId: number, text: string, userId: number | null): Promise<Milestone[]> {
  if (!isDbId(invoiceId)) throw new BooksError("Milestones go on an issued invoice."); // deep audit: a crafted id never reaches the database
  const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, invoiceId));
  if (!inv || inv.kind !== "invoice" || inv.status !== "open") throw new BooksError("Milestones go on an issued invoice.");
  const existing = await recordFor(inv.id);
  if (!text.trim()) {
    if (existing) await db.update(schema.bookRecords).set({ status: "closed", details: { ...existing.details, list: "[]" } }).where(and(eq(schema.bookRecords.id, existing.id), eq(schema.bookRecords.kind, KIND)));
    await bookAudit(userId, "milestones_cleared", "book_invoice", inv.id, {});
    return [];
  }
  assertNoCardNumber(text); // Books audit (Dec 3, 2026): never a card number in the milestone labels
  const list = parseMilestones(text, inv.amountCents);
  const details = { invoiceId: String(inv.id), list: JSON.stringify(list) };
  if (existing) await db.update(schema.bookRecords).set({ details, status: "open", amountCents: inv.amountCents }).where(and(eq(schema.bookRecords.id, existing.id), eq(schema.bookRecords.kind, KIND)));
  else await db.insert(schema.bookRecords).values({ kind: KIND, title: `Invoice ${inv.number ?? inv.id} milestones`, details, amountCents: inv.amountCents, createdBy: userId });
  await bookAudit(userId, "milestones_saved", "book_invoice", inv.id, { list });
  return list;
}

/** Overview reminders: a milestone past its date and not filled, on an invoice still open. */
export async function milestoneReminders(today: string): Promise<{ due: string; label: string; overdue: boolean }[]> {
  if (!(await milestonesOn())) return [];
  const { docDetail } = await import("@/lib/invoices");
  const out: { due: string; label: string; overdue: boolean }[] = [];
  for (const r of await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND))) {
    const list = JSON.parse(r.details.list || "[]") as Milestone[];
    if (!list.length) continue;
    const d = await docDetail(Number(r.details.invoiceId));
    if (!d || d.doc.status !== "open" || d.balanceCents <= 0) continue;
    for (const m of milestoneStates(list, d.paidCents + d.creditCents, today))
      if (m.state === "late") out.push({ due: m.due, label: `Invoice ${d.doc.number ?? d.doc.id}: ${m.label || "milestone"} of ${((m.cents - m.filledCents) / 100).toFixed(2)} not paid`, overdue: true });
  }
  return out;
}
