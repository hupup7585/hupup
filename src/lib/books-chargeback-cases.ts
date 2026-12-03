import { isDbId } from "@/lib/db-id";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, assertNoCardNumber, bookAudit } from "@/lib/books";

/**
 * Books Spec P2-20 (Abraham, Dec 3, 2026): a chargeback case: the card company's deadline for proof, an evidence
 * checklist, the day the proof was sent, and the result (the chargeback's own status: Open, Won, Lost). Books Options,
 * "Chargeback Cases": "" (today) not shown; "on": each open chargeback on Money Out, Refunds has its case, and Overview
 * reminds 7 days before the deadline while the proof is not sent. Kept in Books Records (kind chargeback_case), one per
 * chargeback. Nothing is sent to the card company from here: a person sends the proof on the card company's site.
 */
export const EVIDENCE = [
  ["agreement", "Signed Rental Agreement"],
  ["delivery", "Delivery Record (Time, Address, Who Signed)"],
  ["photos", "Photos at Delivery and Pickup"],
  ["messages", "Messages with the Customer"],
  ["receipt", "Payment Receipt"],
  ["terms", "Cancellation and Refund Terms Agreed"],
] as const;
export type EvidenceKey = string;

/** The proof checklist: Books Options "Chargeback Proof Checklist" (one per line), or the six above when empty. A line
 * with the same words as one above keeps its key, so its ticks stay; a new line starts unticked. */
export async function evidenceList(): Promise<[string, string][]> {
  const { parseLabelList, labelKeys } = await import("@/lib/books-list-parse");
  const own = parseLabelList(await (await import("@/lib/books-options")).booksOptionNow("booksChargebackEvidence")).list;
  if (!own.length) return EVIDENCE.map(([k, l]) => [k, l]);
  const builtIn = own.map((l) => EVIDENCE.find(([, d]) => d.toLowerCase() === l.toLowerCase())?.[0] ?? null);
  const ownKeys = labelKeys(own.filter((_, i) => !builtIn[i]), EVIDENCE.map(([k]) => k));
  let j = 0;
  return own.map((l, i) => [builtIn[i] ?? ownKeys[j++], l]);
}
const KIND = "chargeback_case";
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function casesOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksChargebackCases")) === "on";
}

export type ChargebackCase = { id: number; chargebackId: number; deadline: string | null; submittedOn: string | null; have: EvidenceKey[]; note: string };

const toCase = (r: typeof schema.bookRecords.$inferSelect, list: [string, string][]): ChargebackCase => ({
  id: r.id,
  chargebackId: Number(r.details.chargebackId),
  deadline: r.followUpOn,
  submittedOn: r.details.submittedOn || null,
  have: list.map(([k]) => k).filter((k) => r.details[k] === "yes"),
  note: r.details.note ?? "",
});

export async function casesFor(chargebackIds: number[]): Promise<Map<number, ChargebackCase>> {
  if (!chargebackIds.length) return new Map();
  const rows = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, KIND));
  const want = new Set(chargebackIds);
  const list = await evidenceList();
  return new Map(rows.map((r) => toCase(r, list)).filter((c) => want.has(c.chargebackId)).map((c) => [c.chargebackId, c]));
}

/** Save the case of one chargeback (made the first time). Only while the chargeback is open. */
export async function saveCase(input: { chargebackId: number; deadline?: string; submittedOn?: string; have: string[]; note?: string }, userId: number | null): Promise<ChargebackCase> {
  if (!isDbId(input.chargebackId)) throw new BooksError("That chargeback was not found."); // deep audit: a crafted id never reaches the database
  const [cb] = await db.select().from(schema.bookChargebacks).where(eq(schema.bookChargebacks.id, input.chargebackId));
  if (!cb) throw new BooksError("That chargeback was not found.");
  if (cb.status !== "open") throw new BooksError("This chargeback is closed; its case can no longer change.");
  const deadline = (input.deadline ?? "").trim();
  const submitted = (input.submittedOn ?? "").trim();
  if (deadline && !ISO.test(deadline)) throw new BooksError("Choose the deadline date.");
  if (submitted && !ISO.test(submitted)) throw new BooksError("Choose the date the proof was sent.");
  if (submitted && submitted < cb.disputeDate) throw new BooksError("The proof cannot be sent before the chargeback date.");
  const note = (input.note ?? "").trim().slice(0, 500);
  assertNoCardNumber(note);
  const details: Record<string, string> = { chargebackId: String(cb.id) };
  for (const [k] of await evidenceList()) if (input.have.includes(k)) details[k] = "yes";
  if (submitted) details.submittedOn = submitted;
  if (note) details.note = note;
  const existing = (await casesFor([cb.id])).get(cb.id);
  let id: number;
  if (existing) {
    await db.update(schema.bookRecords).set({ details, followUpOn: deadline || null }).where(and(eq(schema.bookRecords.id, existing.id), eq(schema.bookRecords.kind, KIND)));
    id = existing.id;
  } else {
    const [r] = await db.insert(schema.bookRecords).values({ kind: KIND, title: `Chargeback ${cb.id}`, details, orderId: cb.orderId, amountCents: cb.amountCents, startsOn: cb.disputeDate, followUpOn: deadline || null, createdBy: userId }).returning();
    id = r.id;
  }
  await bookAudit(userId, "chargeback_case_saved", "book_chargeback", cb.id, { deadline: deadline || null, submittedOn: submitted || null, have: Object.keys(details).filter((k) => details[k] === "yes") });
  return (await casesFor([cb.id])).get(cb.id)!;
}

/** Open chargebacks whose deadline is within 7 days (or passed) and whose proof is not sent yet. */
export async function caseReminders(today: string): Promise<{ due: string; label: string; overdue: boolean; cents: number }[]> {
  if (!(await casesOn())) return [];
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const open = await db.select().from(schema.bookChargebacks).where(eq(schema.bookChargebacks.status, "open"));
  const cases = await casesFor(open.map((c) => c.id));
  const out: { due: string; label: string; overdue: boolean; cents: number }[] = [];
  const proofs = (await evidenceList()).length;
  // how many days before the deadline the reminder shows: Books Options, empty = 7 (rule R2)
  const ahead = (await import("@/lib/books-list-parse")).parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksChargebackRemindDays"), 1, 60).days ?? 7;
  for (const cb of open) {
    const k = cases.get(cb.id);
    if (!k?.deadline || k.submittedOn || k.deadline > addDaysISO(today, ahead)) continue;
    const missing = proofs - k.have.length;
    out.push({ due: k.deadline, label: `Chargeback ${cb.id}: proof due to the card company${missing ? ` (${missing} of ${proofs} proofs not ticked)` : ""}`, overdue: k.deadline < today, cents: cb.amountCents });
  }
  return out;
}

