import { isDbId } from "@/lib/db-id";
import { and, desc, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError, bookAudit } from "@/lib/books";

/**
 * Books Spec (Abraham, Dec 3, 2026), one register (Books Options "Books Records", "" (today) not shown, "on" shown on
 * Bookkeeping, Records), kept for good (closed, never deleted); nothing here pays, renews, buys or claims anything:
 *  - P2-22 collection notes: customer or booking, how contacted, what was said, promised date, follow-up date, staff.
 *  - P2-45 staff reimbursement requests: who, what, amount, receipt; the Owner approves or declines. Approval does not
 *    pay: a person records the payment in Expenses as usual.
 *  - P2-57 insurance policies (company, agent, policy number, coverage, limits, deductible, dates, premium).
 *  - P2-58 insurance claims (incident, booking, claim number, amounts, status).
 *  - P2-59 permits, inspections, certifications, vehicle registrations and certificates, with renewal dates.
 *  - P2-60 reminders before a policy, permit or registration ends (Overview reminders, 30 days ahead) and follow-ups.
 *  - P2-36 vendors: payment terms, default expense category, the date a W-9 is on file (the form itself is kept with
 *    the accountant: tax IDs are not stored here, question Q13), and whether the vendor gets a 1099.
 *  - P2-43 purchase orders: vendor, items, number, amount; open until received; the bill is entered in Bills by a
 *    person after checking what came (nothing becomes a bill by itself).
 *  - P4-7 damage and incident records (item, booking, what happened, cost, who pays, photos, claim number) and P4-8
 *    rain or weather cancellations (forecast, decision, a note on the deposit). No charge, deduction or refund is made
 *    from a record: the Owner decides and it goes through the usual approval.
 *  - P4-6 damage deposit deductions: the deposit held, the inspection, the deduction asked for and why. Only the Owner
 *    approves or declines it; approval moves no money (the rest of the deposit is refunded, or the deduction kept,
 *    through the usual paths and the Owner's refund approval).
 *  - P4-9 repair and maintenance log (item, work, parts, labor, cost, back in service with who checked it). The cost is
 *    entered as an expense with the item chosen, as today; a unit's own status stays in Inventory.
 *  - P2-53 1099 filings: tax year, who filed (the accountant files; nothing is filed from here), confirmation number,
 *    accepted date, corrections, and the day the copies went to the people paid.
 *  - P2-23 disputed charges (a customer disputes a charge with us, not with the card company): the booking, items,
 *    the customer's reason, the proof we have, where the agreement, delivery record and photos are, and the decision.
 *    Closing it records the decision only: no refund, credit, settlement or write-off is made by it (those go through
 *    the Owner's approval as always).
 */
export const RECORD_KINDS = {
  collection: { label: "Collection Note", fields: ["how", "said", "promised"] },
  reimbursement: { label: "Staff Reimbursement Request", fields: ["who", "what"] },
  insurance: { label: "Insurance Policy", fields: ["company", "agent", "number", "coverage", "limits", "deductible", "premium"] },
  claim: { label: "Insurance Claim", fields: ["incident", "number", "policy"] },
  permit: { label: "Permit, Inspection, Certificate or Registration", fields: ["type", "number", "issuer"] },
  vendor: { label: "Vendor", fields: ["terms", "account", "w9", "is1099", "classification"] },
  purchase_order: { label: "Purchase Order", fields: ["vendorName", "items", "number"] },
  incident: { label: "Damage or Incident", fields: ["item", "incident", "damageCost", "whoPays", "photos", "claimNumber"] },
  damage_deposit: { label: "Damage Deposit Deduction", fields: ["held", "inspection", "deduction", "deductionWhy"] },
  repair: { label: "Repair or Maintenance", fields: ["item", "work", "parts", "labor", "repairCost", "backInService"] },
  weather: { label: "Rain or Weather Cancellation", fields: ["forecast", "weatherDecision", "moneyNote"] },
  filing1099: { label: "1099 Filing", fields: ["taxYear", "filedBy", "confirmation", "accepted", "corrected", "copiesSent"] },
  dispute: { label: "Disputed Charge", fields: ["disputedItems", "reason", "proof", "agreement", "deliveryRecord", "photos", "decision"] },
} as const;
export type RecordKind = keyof typeof RECORD_KINDS;
export const FIELD_LABEL: Record<string, string> = {
  how: "How Contacted",
  said: "What Was Said",
  promised: "Promised Payment Date",
  who: "Staff Member",
  what: "What It Was For",
  company: "Insurance Company",
  agent: "Agent",
  number: "Number",
  coverage: "Coverage",
  limits: "Limits",
  deductible: "Deductible",
  premium: "Premium",
  incident: "What Happened",
  policy: "Policy",
  type: "Type",
  issuer: "Issued By",
  terms: "Payment Terms",
  account: "Default Expense Category",
  w9: "W-9 on File (Date)",
  is1099: "Gets a 1099 (Yes or No)",
  classification: "Business Type (Person, LLC, Partnership, Corporation)",
  vendorName: "Vendor",
  items: "Items Ordered",
  disputedItems: "Items Disputed",
  reason: "Customer's Reason",
  proof: "Proof We Have",
  agreement: "Rental Agreement (Where Kept)",
  deliveryRecord: "Delivery Record (Where Kept)",
  photos: "Photos (Where Kept)",
  decision: "Decision",
  item: "Item",
  damageCost: "Repair or Replacement Cost",
  whoPays: "Who Pays (the Owner Decides)",
  claimNumber: "Insurance Claim Number",
  held: "Deposit Held",
  inspection: "Inspection (Date, Who, What Was Found)",
  deduction: "Deduction Asked For",
  deductionWhy: "Why (Photos and Repair Cost)",
  work: "Work Done",
  parts: "Parts",
  labor: "Labor (Who and Hours)",
  repairCost: "Total Cost",
  backInService: "Back in Service (Date and Who Checked It)",
  forecast: "Forecast or Weather",
  weatherDecision: "Decision (Moved, Cancelled, Went Ahead)",
  moneyNote: "Deposit or Refund Note (the Owner Approves Any Refund)",
  taxYear: "Tax Year",
  filedBy: "Filed By (the Accountant or the Owner)",
  confirmation: "Confirmation Number",
  accepted: "Accepted On",
  corrected: "Corrected (What and When)",
  copiesSent: "Copies Sent to the People On",
};

/** Records only the Owner approves or declines (approval moves no money). */
const OWNER_DECIDES = new Set(["reimbursement", "damage_deposit"]);

export async function recordsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksRecords")) === "on";
}

const iso = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function addRecord(input: { kind: string; title: string; details: Record<string, string>; orderId?: number | null; customerId?: number | null; amountCents?: number | null; startsOn?: string | null; endsOn?: string | null; followUpOn?: string | null; fileId?: number | null; userId: number | null }) {
  if (!Object.prototype.hasOwnProperty.call(RECORD_KINDS, input.kind)) throw new BooksError("Choose what kind of record this is.");
  const title = input.title.trim();
  if (!title) throw new BooksError("Give the record a name.");
  const { assertNoCardNumber } = await import("@/lib/books");
  const fields = RECORD_KINDS[input.kind as RecordKind].fields as readonly string[];
  const details: Record<string, string> = {};
  for (const k of fields) if (input.details[k]?.trim()) details[k] = input.details[k].trim().slice(0, 500);
  assertNoCardNumber(title, ...Object.values(details));
  if (input.kind === "reimbursement" && !(input.amountCents && input.amountCents > 0)) throw new BooksError("Enter the amount to pay back.");
  if (input.kind === "damage_deposit" && !(input.amountCents && input.amountCents > 0)) throw new BooksError("Enter the deduction amount.");
  if (details.is1099 && !/^(yes|no)$/i.test(details.is1099)) throw new BooksError("Gets a 1099: write Yes or No.");
  if (details.w9 && !/^\d{4}-\d{2}-\d{2}$/.test(details.w9)) throw new BooksError("W-9 on file: write the date like 2026-12-03.");
  if (details.taxYear && !/^20\d{2}$/.test(details.taxYear)) throw new BooksError("Tax year: write the year like 2026.");
  if (/\b\d{2}-\d{7}\b|\b\d{3}-\d{2}-\d{4}\b/.test(Object.values(details).join(" ") + " " + title)) throw new BooksError("Tax ID numbers are not stored here. Keep them with the accountant.");
  const s = iso(input.startsOn), e = iso(input.endsOn);
  if (s && e && e < s) throw new BooksError("The end date can't be before the start date.");
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: input.kind, title: title.slice(0, 200), details, orderId: input.orderId ?? null, customerId: input.customerId ?? null, amountCents: input.amountCents ?? null, startsOn: s, endsOn: e, followUpOn: iso(input.followUpOn), fileId: input.fileId ?? null, createdBy: input.userId, status: OWNER_DECIDES.has(input.kind) ? "requested" : "open" })
    .returning();
  await bookAudit(input.userId, "record_added", "book_record", r.id, { kind: r.kind, title: r.title });
  return r;
}

/** Reimbursement: the Owner approves or declines (once). Other records: closed with a note. Never deleted. */
export async function decideRecord(id: number, decision: "approved" | "declined" | "closed", staff: { role: string; userId: number | null }, note = "") {
  if (!isDbId(id)) throw new BooksError("Record not found."); // deep audit: a crafted id never reaches the database
  const [r] = await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.id, id));
  if (!r) throw new BooksError("Record not found.");
  if (OWNER_DECIDES.has(r.kind)) {
    const what = r.kind === "reimbursement" ? "reimbursement" : "deposit deduction";
    if (decision === "closed") throw new BooksError(`A ${what} request is approved or declined.`);
    if (staff.role !== "owner") throw new BooksError(`Only the Owner approves or declines a ${what}.`);
    if (r.status !== "requested") throw new BooksError("That request was already decided.");
  } else {
    if (decision !== "closed") throw new BooksError("This record is closed, not approved.");
    if (r.status === "closed") throw new BooksError("That record is already closed.");
    if (r.kind === "dispute" && !note.trim() && !r.details.decision) throw new BooksError("Write the decision before closing a disputed charge.");
  }
  const details = note.trim() ? { ...r.details, decisionNote: note.trim().slice(0, 300) } : r.details;
  const done = await db.update(schema.bookRecords).set({ status: decision, decidedBy: staff.userId, decidedAt: new Date(), details }).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.status, r.status))).returning();
  if (!done.length) throw new BooksError("That record changed meanwhile. Look again.");
  await bookAudit(staff.userId, `record_${decision}`, "book_record", id, { kind: r.kind, note: note.trim() || null });
  return done[0];
}

export async function listRecords(kinds?: string[]) {
  const q = db.select().from(schema.bookRecords);
  return (kinds?.length ? q.where(inArray(schema.bookRecords.kind, kinds)) : q).orderBy(desc(schema.bookRecords.createdAt), desc(schema.bookRecords.id));
}

/** How many days before a policy or permit ends its reminder shows: Books Options, empty = 30 (rule R2). */
export async function renewRemindDays(): Promise<number> {
  const { parseDays } = await import("@/lib/books-list-parse");
  return parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksRenewRemindDays"), 1, 180).days ?? 30;
}

/** P2-60: policies and permits ending soon (30 days, or the Owner's number) and follow-ups due, for Overview reminders. */
export async function recordReminders(today: string, until: string) {
  if (!(await recordsOn())) return [];
  const out: { due: string; label: string; overdue: boolean; cents?: number }[] = [];
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const ahead = await renewRemindDays();
  for (const r of await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.status, "open"), isNotNull(schema.bookRecords.endsOn), lte(schema.bookRecords.endsOn, addDaysISO(until, ahead)))))
    if (r.kind === "insurance" || r.kind === "permit") out.push({ due: addDaysISO(r.endsOn!, -ahead) < today ? today : addDaysISO(r.endsOn!, -ahead), label: `${RECORD_KINDS[r.kind as RecordKind].label} ends ${r.endsOn}: ${r.title} (renew it yourself; nothing renews here)`, overdue: r.endsOn! < today });
  for (const r of await db.select().from(schema.bookRecords).where(and(inArray(schema.bookRecords.status, ["open", "requested"]), isNotNull(schema.bookRecords.followUpOn), lte(schema.bookRecords.followUpOn, until))))
    out.push({ due: r.followUpOn!, label: `Follow up: ${r.title}`, overdue: r.followUpOn! < today });
  return out;
}
