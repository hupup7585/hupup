import { isDbId } from "@/lib/db-id";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan items approved Dec 3, 2026, 2:52 PM ET (Complete Rental System, Appendix A p51), both Off to start:
 *  - A833 "Vendor Contracts": each supplier contract (vendor, what it covers, start and end dates, amount, renewal and
 *    notes). Contracts ending within 30 days show on Overview. Ending a contract keeps it (status ended); nothing is
 *    deleted.
 *  - A835 "Vendor Email Templates": the Owner's own email wordings for suppliers (an order, a quote request, a
 *    renewal); a template fills in {vendor}, {date} and {business} and opens in the Owner's own email program (a mail
 *    link). Nothing is sent from here, and these go to suppliers only, never to customers. The Owner writes the words.
 * Kept in Books Records (kinds vendor_contract and vendor_template) and the Activity log.
 */
const CONTRACT = "vendor_contract";
const TEMPLATE = "vendor_template";
const iso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

export async function vendorContractsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksVendorContracts")) === "on";
}
export async function vendorEmailsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksVendorEmails")) === "on";
}

export type ContractInput = { vendor: string; covers: string; startsOn: string; endsOn: string; cents: number | null; renewal: string; notes: string };

export async function addContract(c: ContractInput, userId: number | null) {
  const { BooksError, bookAudit, assertNoCardNumber } = await import("@/lib/books");
  if (!(await vendorContractsOn())) throw new BooksError("Vendor contracts are off. Books Options, Vendor Contracts, turns them on.");
  const vendor = c.vendor.trim().slice(0, 100);
  if (!vendor) throw new BooksError("Enter the vendor's name.");
  if (!iso(c.startsOn)) throw new BooksError("Enter the start date like 2027-01-01.");
  if (c.endsOn && !iso(c.endsOn)) throw new BooksError("Enter the end date like 2027-12-31.");
  if (c.endsOn && c.endsOn < c.startsOn) throw new BooksError("The end date is before the start date.");
  if (c.cents !== null && (!Number.isInteger(c.cents) || c.cents < 0)) throw new BooksError("Enter the amount like 1200.00.");
  for (const t of [c.covers, c.renewal, c.notes]) assertNoCardNumber(t);
  const [r] = await db
    .insert(schema.bookRecords)
    .values({ kind: CONTRACT, title: vendor, details: { covers: c.covers.trim().slice(0, 300), renewal: c.renewal.trim().slice(0, 200), notes: c.notes.trim().slice(0, 500) }, amountCents: c.cents, startsOn: c.startsOn, endsOn: c.endsOn || null, createdBy: userId })
    .returning();
  await bookAudit(userId, "vendor_contract_added", "book_record", r.id, { vendor, startsOn: c.startsOn, endsOn: c.endsOn || null, cents: c.cents });
  return r;
}

export async function endContract(id: number, userId: number | null) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!isDbId(id)) throw new BooksError("Contract not found.");
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.kind, CONTRACT)));
  if (!r) throw new BooksError("Contract not found.");
  if (r.status === "ended") throw new BooksError("This contract is already ended.");
  await db.update(schema.bookRecords).set({ status: "ended", decidedBy: userId, decidedAt: new Date() }).where(eq(schema.bookRecords.id, id));
  await bookAudit(userId, "vendor_contract_ended", "book_record", id, { vendor: r.title });
}

export async function listContracts() {
  return db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, CONTRACT)).orderBy(asc(schema.bookRecords.endsOn), asc(schema.bookRecords.id));
}

/** Open contracts ending from today to the Owner's days ahead (Books Options, empty 30), or already past their end date
 *  and not marked ended. */
export async function contractsEndingSoon(today: string, days?: number) {
  if (!(await vendorContractsOn())) return [];
  if (days === undefined) {
    const { parseDays } = await import("@/lib/books-list-parse");
    days = parseDays(await (await import("@/lib/books-options")).booksOptionNow("booksContractRemindDays"), 1, 180).days ?? 30;
  }
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const until = addDaysISO(today, days);
  return (await listContracts()).filter((c) => c.status === "open" && c.endsOn && c.endsOn <= until);
}

/* ------------------------------------------------------------------ A835 email templates */

export async function saveTemplate(t: { id?: number | null; name: string; subject: string; body: string }, userId: number | null) {
  const { BooksError, bookAudit, assertNoCardNumber } = await import("@/lib/books");
  if (!(await vendorEmailsOn())) throw new BooksError("Vendor email templates are off. Books Options, Vendor Email Templates, turns them on.");
  if (t.id != null && !isDbId(t.id)) throw new BooksError("Template not found.");
  const name = t.name.trim().slice(0, 60);
  const subject = t.subject.trim().slice(0, 150);
  const body = t.body.trim().slice(0, 3000);
  if (!name || !subject || !body) throw new BooksError("Enter a name, a subject and the email's words.");
  assertNoCardNumber(`${subject}\n${body}`);
  if (t.id) {
    const [old] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.id, t.id), eq(schema.bookRecords.kind, TEMPLATE)));
    if (!old) throw new BooksError("Template not found.");
    await db.update(schema.bookRecords).set({ title: name, details: { subject, body } }).where(eq(schema.bookRecords.id, old.id));
    await bookAudit(userId, "vendor_template_saved", "book_record", old.id, { before: { name: old.title, ...old.details }, after: { name, subject, body } });
    return old.id;
  }
  const [r] = await db.insert(schema.bookRecords).values({ kind: TEMPLATE, title: name, details: { subject, body }, createdBy: userId }).returning();
  await bookAudit(userId, "vendor_template_saved", "book_record", r.id, { before: null, after: { name, subject, body } });
  return r.id;
}

export async function retireTemplate(id: number, userId: number | null) {
  const { BooksError, bookAudit } = await import("@/lib/books");
  if (!isDbId(id)) throw new BooksError("Template not found.");
  const [r] = await db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.id, id), eq(schema.bookRecords.kind, TEMPLATE)));
  if (!r) throw new BooksError("Template not found.");
  await db.update(schema.bookRecords).set({ status: "void" }).where(eq(schema.bookRecords.id, id));
  await bookAudit(userId, "vendor_template_retired", "book_record", id, { name: r.title });
}

export async function listTemplates() {
  return db.select().from(schema.bookRecords).where(and(eq(schema.bookRecords.kind, TEMPLATE), eq(schema.bookRecords.status, "open"))).orderBy(asc(schema.bookRecords.title));
}

/** The template with {vendor}, {date} and {business} filled in, and a mail link that opens the Owner's email program. */
export function fillTemplate(t: { subject: string; body: string }, v: { vendor: string; date: string; business: string; to?: string }) {
  const f = (s: string) => s.replace(/\{vendor\}/g, v.vendor).replace(/\{date\}/g, v.date).replace(/\{business\}/g, v.business);
  const subject = f(t.subject);
  const body = f(t.body);
  const to = (v.to ?? "").trim();
  const safeTo = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(to) ? to : "";
  return { subject, body, mailto: `mailto:${encodeURIComponent(safeTo).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
}
