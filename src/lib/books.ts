import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { redirect } from "next/navigation";
import { addDays, todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { DEFAULT_AGING_DAYS, bucketFor } from "@/lib/books-settings";
import { COUNTY_TOWNS, REPLACES_BUILT_IN, countyFor, countyListFor } from "@/lib/county-towns";
export { COUNTY_TOWNS, REPLACES_BUILT_IN, countyFor };
import { RECORD_KEYS, recordAs, type PayMethod } from "@/lib/payment-methods";

/**
 * Bookkeeping (Abraham T). Owner only; a user can be given access later with the "bookkeeping" permission override.
 * Rules: nothing is ever deleted (database triggers refuse it), ledger rows are never edited (a correction is a new
 * row with the opposite amounts), locked months take no new rows, every change is in the audit log, and no full card
 * number or security code is ever stored (text that looks like a card number is refused).
 */

export const MONEY_IN = ["income", "deposit", "cancellation_fee"] as const;
export const MONEY_OUT = ["expense", "refund", "processor_fee", "contractor"] as const;
export type EntryKind = (typeof MONEY_IN)[number] | (typeof MONEY_OUT)[number];
export const KIND_LABEL: Record<EntryKind, string> = {
  income: "Income",
  deposit: "Deposit",
  cancellation_fee: "Cancellation fee",
  expense: "Expense",
  refund: "Refund",
  processor_fee: "Processor fee",
  contractor: "Staff or contractor payment",
};
export const METHODS = ["cash", "check", "zelle", "card", "sola", "stripe", "bank", "other"] as const;
/**
 * Deep check Nov 29 05:58: a card payment by phone (Sola PhonePay, either line) is booked as "sola_phonepay" (shown
 * "Sola (phone)"), so it is matched to the Sola deposit and gets its fee estimate; it was booked as "other". Not on the
 * hand-typed method list (only the phone line books it).
 */
const AUTO_METHODS: Record<string, string> = { sola_phonepay: "sola_phonepay", sola_phonepay_custom: "sola_phonepay" };
/**
 * Item 59 follow-up (Payments, Dec 2, 2026): Bookkeeping follows General settings > Payment Methods. The Owner's own
 * methods that are on and shown in Bookkeeping are offered next to the books' own list; one is booked as "other" with
 * its name. With nothing set there, the lists and what is booked are exactly as before.
 */
export function ownBookMethods(list: PayMethod[]): { value: string; label: string }[] {
  return list.filter((m) => !m.builtIn && m.on && m.shows.includes("bookkeeping")).map((m) => ({ value: m.key, label: m.name }));
}
/**
 * What a method chosen in Bookkeeping is booked as (null: not on the list). `booking`: the payment of an invoice made
 * from a booking, which is the booking's own payment, so it follows "Record a payment" on the order page (a built-in
 * method turned off there is refused); a books method that page does not have (card, Stripe, bank) is "other", as before.
 */
// Website-First p7 (Dec 3, 2026): with the Admin switch offlineBankTransferOn (`bank`, Off = today) a booking's bank
// transfer is booked as "bank", as Record a Payment on the order page then offers it; without it "other", as before
export function bookMethod(raw: string, list: PayMethod[], booking = false, opts: { bank?: boolean } = {}): { method: string; name: string | null } | null {
  if (!raw) return { method: "", name: null };
  if (booking && raw === "bank" && opts.bank) return { method: "bank", name: null };
  const own = list.find((m) => m.key === raw && !m.builtIn);
  if (own) {
    const r = recordAs(raw, list);
    return r ? { method: "other", name: r.name } : null;
  }
  if (booking) {
    if (RECORD_KEYS.includes(raw)) return recordAs(raw, list) ? { method: raw, name: null } : null;
    return (METHODS as readonly string[]).includes(raw) ? { method: "other", name: null } : null;
  }
  return (METHODS as readonly string[]).includes(raw) ? { method: raw, name: null } : null;
}
/** The note a payment by the Owner's own method carries, so the books say how it was paid. */
export const paidByNote = (notes: string | null, name: string | null) => (name ? [notes, `Paid by ${name}.`].filter(Boolean).join(" ") : notes);
export const isMoneyIn = (k: string) => (MONEY_IN as readonly string[]).includes(k);
/** + for money in, - for money out */
export const signed = (kind: string, cents: number) => (isMoneyIn(kind) ? cents : -cents);

export class BooksError extends Error {}

/** Owner, or a user the Owner gave the "bookkeeping" permission. */
export async function requireBooks() {
  const s = await currentStaff();
  if (!s) redirect("/admin/login");
  if (await canUseBooks(s)) return s;
  redirect("/admin");
}

/**
 * The old "bookkeeping" override (before Staff > Roles): full Books access, as before. Never for a Delivery login
 * (new plan WF-38: drivers never receive financial data; the old override is no Staff > Roles screen, so it left the
 * login working as Delivery while it opened Books and the orders CSV).
 */
async function oldBooksOverride(userId: number | null, role: string) {
  if (!userId || role === "delivery") return false;
  const [o] = await db
    .select()
    .from(schema.userPermissionOverrides)
    .where(and(eq(schema.userPermissionOverrides.userId, userId), eq(schema.userPermissionOverrides.permission, "bookkeeping")));
  return !!o?.allowed;
}

/**
 * Books deep check B-01 (Dec 3, 2026): the "Books (Bookkeeping)" tick in Staff > Roles now opens Books (it showed in the
 * side menu but every Books page sent the person back to the dashboard). Read only, unless also "Books: add and correct
 * entries"; downloads need "Books: download reports". Nobody but the Owner has any of them until the Owner ticks them.
 */
export async function canUseBooks(s: { role: string; userId: number | null }) {
  if (s.role === "owner") return true;
  if (!s.userId) return false;
  const { can } = await import("@/lib/staff-perms");
  if (await can(s as never, "/admin/bookkeeping")) return true;
  return oldBooksOverride(s.userId, s.role);
}

export async function canWriteBooks(s: { role: string; userId: number | null }) {
  if (s.role === "owner") return true;
  if (!s.userId) return false;
  const { can } = await import("@/lib/staff-perms");
  if ((await can(s as never, "/admin/bookkeeping")) && (await can(s as never, "action:booksWrite"))) return true;
  return oldBooksOverride(s.userId, s.role);
}

export async function canExportBooks(s: { role: string; userId: number | null }) {
  if (s.role === "owner") return true;
  if (!s.userId) return false;
  const { can } = await import("@/lib/staff-perms");
  if ((await can(s as never, "/admin/bookkeeping")) && (await can(s as never, "action:booksExport"))) return true;
  return oldBooksOverride(s.userId, s.role);
}

export const BOOKS_READ_ONLY = "Only the Owner, or someone the Owner allowed (Staff > Roles: Books: add and correct entries), can change the books.";

/** For a Books action: Books open and allowed to change the books, else the read-only message (as a BooksError). */
export async function requireBooksWrite() {
  const s = await requireBooks();
  if (!(await canWriteBooks(s))) throw new BooksError(BOOKS_READ_ONLY);
  return s;
}

/**
 * Payments decision Y48 alternative (Off to start = today): "Secretary may send invoices". With the switch on, a Secretary
 * without Books access may still open Books > Invoices and an invoice's page, make an invoice or quote and email it.
 */
export async function canSendBooksInvoices(s: { role: string; userId: number | null }) {
  if (await canUseBooks(s)) return true;
  const { getSettings } = await import("@/lib/settings");
  return (await import("@/lib/money-alternatives")).secretaryMaySendInvoices((await getSettings()) as unknown as Record<string, unknown>, s.role);
}

/** Y48 (switch on): the signed-in Secretary allowed to send invoices without Books access, else null (then requireBooks). */
export async function invoiceSender() {
  const s = await currentStaff().catch(() => null);
  if (!s || s.role !== "secretary" || (await canUseBooks(s))) return null;
  return (await canSendBooksInvoices(s)) ? s : null;
}

export async function bookAudit(userId: number | null, action: string, entityType: string, entityId: string | number | null, after: Record<string, unknown>, exec: Pick<typeof db, "insert"> = db) {
  await exec.insert(schema.auditLog).values({ userId, action: `books.${action}`, entityType, entityId: entityId === null ? null : String(entityId), after });
}

/** "$1,234.56", "1234.5", "12" -> cents. Null when not a valid amount. */
export function parseMoney(v: unknown): number | null {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  // Books audit (Dec 3, 2026): one amount above $10,000,000 is a typo (extra zeros) and would overflow the database
  // column with a page error; it is asked again instead
  return Math.abs(c) > BOOKS_MAX_CENTS ? null : c;
}

/** The largest single amount the books accept, in cents ($10,000,000). */
export const BOOKS_MAX_CENTS = 1_000_000_000;

/**
 * Books Spec P3-4 (Dec 3, 2026): a bank or card account number in a statement line is kept as its last four digits
 * ("ACCT 123456789" becomes "ACCT ...6789"), when the file is read in and wherever a line is shown. Only digits after
 * an account word are masked: check numbers, amounts and reference numbers stay as they are.
 */
export function maskAccountNumbers(text: string): string {
  return text.replace(/\b(acct|account|acc|a\/c|chk|checking|sav|savings|card|ending in)\b([\s#:.\-x*]*)(\d[\d -]{4,}\d)/gi, (_m, word: string, sep: string, num: string) => {
    const d = num.replace(/\D/g, "");
    return d.length >= 6 ? `${word}${sep}...${d.slice(-4)}` : `${word}${sep}${num}`;
  });
}

function luhn(d: string) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

/** Refuse text that contains something that looks like a full card number (13-19 digits passing the Luhn check). */
export function assertNoCardNumber(...texts: (string | null | undefined)[]) {
  for (const t of texts) {
    for (const m of String(t ?? "").match(/\d[\d -]{11,}\d/g) ?? []) {
      const d = m.replace(/\D/g, "");
      if (d.length >= 13 && d.length <= 19 && luhn(d)) throw new BooksError("That looks like a card number. Never store card numbers; use the last 4 digits at most.");
    }
  }
}

/** Books audit Dec 2, 2026: a real calendar date only (2027-02-31 passed and the save failed with a page error). */
export const isoDate = (v: unknown) => {
  const t = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  // Books audit (Dec 3, 2026): a typo year (0202, 2206) was saved and threw the reports off; the books cover 2000 to 2099
  if (t < "2000-01-01" || t > "2099-12-31") return null;
  const d = new Date(`${t}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : null;
};

export async function isLocked(dateIso: string, exec: Pick<typeof db, "select"> = db) {
  const [l] = await exec.select().from(schema.bookLocks).where(eq(schema.bookLocks.month, dateIso.slice(0, 7)));
  return l?.status === "locked";
}

export type NewEntry = {
  entryDate: string;
  kind: EntryKind;
  category?: string | null;
  amountCents: number;
  rentalCents?: number;
  deliveryCents?: number;
  taxCents?: number;
  tipCents?: number;
  /** The part that paid for custom-amount services (Nov 26, 2026) */
  servicesCents?: number;
  method?: string | null;
  checkNo?: string | null;
  party?: string | null;
  orderId?: number | null;
  invoiceId?: number | null;
  billId?: number | null;
  productId?: number | null;
  projectId?: number | null;
  personName?: string | null;
  county?: string | null;
  taxExempt?: boolean;
  ref?: string | null;
  notes?: string | null;
  fileId?: number | null;
  source?: "auto" | "manual";
  correctsId?: number | null;
  /** Books deep check B-31: the sales tax return a "Sales tax" payment is for */
  taxPeriod?: string | null;
  /** Q18: the business location (only when the Owner lists locations) */
  location?: string | null;
};

/** `exec`: a transaction to add the entry inside (every read and write of this entry then uses it). */
export async function addEntry(e: NewEntry, userId: number | null, exec: Pick<typeof db, "insert" | "select"> = db) {
  if (!isoDate(e.entryDate)) throw new BooksError("Enter a date.");
  if (![...MONEY_IN, ...MONEY_OUT].includes(e.kind)) throw new BooksError("Choose a type.");
  if (!Number.isInteger(e.amountCents) || (e.amountCents <= 0 && !e.correctsId)) throw new BooksError("Enter an amount greater than zero.");
  if (e.method && !(METHODS as readonly string[]).includes(e.method) && e.method !== "sola_phonepay") throw new BooksError("Choose a payment method.");
  // Hark's Admin list 1 (Nov 26, 2026): a check recorded on a booking (New booking, the order page) is booked
  // automatically even without its number, so it is never missing from Bookkeeping; the entry says so
  const autoCheck = e.method === "check" && e.source === "auto" && !e.checkNo;
  if (e.method === "check" && e.kind !== "expense" && !e.checkNo && !e.correctsId && !autoCheck) throw new BooksError("Enter the check number.");
  if (autoCheck) e = { ...e, notes: [e.notes, "Check number not entered on the booking."].filter(Boolean).join(" ") };
  // Deep check Nov 29 U13: an entry typed in (an invoice payment too, not only Add entry) never has tax, tip and delivery
  // above its amount (the P&L showed negative income). Automatic and correction entries are worked out by the code.
  if (e.source !== "auto" && !e.correctsId && (e.taxCents ?? 0) + (e.tipCents ?? 0) + (e.deliveryCents ?? 0) > e.amountCents) throw new BooksError("Tax, tip and delivery can't add up to more than the amount.");
  assertNoCardNumber(e.notes, e.party, e.checkNo, e.ref, e.personName, e.category);
  if (await isLocked(e.entryDate, exec)) throw new BooksError(`${e.entryDate.slice(0, 7)} is locked. Date the entry in an open month.`);
  const [row] = await exec
    .insert(schema.bookEntries)
    .values({
      ...e,
      category: e.category || null,
      method: e.method || null,
      checkNo: e.checkNo || null,
      party: e.party?.trim() || null,
      personName: e.personName?.trim() || null,
      notes: e.notes?.trim() || null,
      source: e.source ?? "manual",
      createdBy: userId,
    })
    .returning();
  await bookAudit(userId, e.correctsId ? "correction" : "entry_added", "book_entry", row.id, { ...e }, exec);
  return row;
}

/** A correction: a new row with the opposite amounts, dated today (or the given open-month date). The original stays. */
export async function reverseEntry(id: number, reason: string, userId: number | null, date = todayISO()) {
  if (!reason.trim()) throw new BooksError("Say why it's being corrected.");
  // Deep check A8 (Nov 27, 2026): the original is locked while it is checked and its correction is added, so two
  // clicks at once can't both correct it; a correction itself is never corrected again
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM book_entries WHERE id = ${id} FOR UPDATE`);
    const [o] = await tx.select().from(schema.bookEntries).where(eq(schema.bookEntries.id, id));
    if (!o) throw new BooksError("Entry not found.");
    if (o.correctsId) throw new BooksError("This entry is itself a correction. Add a new entry instead.");
    const [already] = await tx.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(eq(schema.bookEntries.correctsId, id));
    if (already) throw new BooksError("This entry was already corrected.");
    // Books audit Dec 2, 2026: a bank or card statement line matched to this entry stayed "matched" to an entry that no
    // longer counts, so it never showed again as needing a match. It goes back to the lines waiting for a match.
    await tx.execute(sql`UPDATE book_bank_lines SET status = 'unmatched', matched_entry_ids = '[]'::jsonb, match_note = ${`Back to unmatched: entry number ${id} was corrected`} WHERE status = 'matched' AND matched_entry_ids @> ${JSON.stringify([id])}::jsonb`);
    return addEntry(
      {
        entryDate: date,
        kind: o.kind as EntryKind,
        category: o.category,
        amountCents: -o.amountCents,
        rentalCents: -o.rentalCents,
        deliveryCents: -o.deliveryCents,
        taxCents: -o.taxCents,
        tipCents: -o.tipCents,
        servicesCents: -o.servicesCents,
        method: o.method,
        checkNo: o.checkNo,
        party: o.party,
        orderId: o.orderId,
        invoiceId: o.invoiceId,
        billId: o.billId,
        productId: o.productId,
        projectId: o.projectId,
        personName: o.personName,
        county: o.county,
        taxExempt: o.taxExempt,
        ref: o.ref,
        taxPeriod: o.taxPeriod, // B-31: a corrected sales tax payment is owed again for its period
        location: o.location, // Q18: a correction counts at the same location
        notes: `Correction of entry #${o.id}: ${reason.trim()}`,
        source: "manual",
        correctsId: o.id,
      },
      userId,
      tx,
    );
  });
}

/**
 * A booking payment arrived (Sola webhook or staff "mark paid"): record it as income automatically, split into rental,
 * delivery, custom-amount services, sales tax and anything paid above the total (tip). Never throws into the payment flow.
 */
export async function recordBookingPayment(orderId: number, cents: number, method: string, ref?: string | null, date = todayISO(), extra: { invoiceId?: number; checkNo?: string | null; party?: string | null; notes?: string | null; userId?: number | null } = {}) {
  try {
    if (cents <= 0) return;
    // Books deep check B-45 (Dec 3, 2026): who recorded it: the staff member who recorded it by hand, or who started
    // the card charge (Charge Card Now or the saved card, in the last 2 hours) that this Sola payment came from; no one
    // for the website's pay page and the phone line (shown as automatic)
    const recordedBy = extra.userId !== undefined ? extra.userId : await staffWhoStartedCharge(orderId, method);
    // Books audit Dec 2, 2026: the Owner's added towns are read before the transaction (a read outside it, while it holds
    // the connection, would wait for it)
    const extraTowns = await ownerCountyTowns();
    // Books deep check B-29 (Dec 3, 2026): money paid above what is left on the order is a tip (today) or, with
    // "Money Paid Above the Total" set to refund due, its own "Overpayment (refund due)" entry (never a sale)
    const extraIsRefund = (await (await import("@/lib/books-options")).booksOptionNow("booksOverpaidExtra")) === "refund";
    // Books deep check B-20 (Dec 3, 2026): with deposits on and "Deposits in the Books" set, the first payment that does
    // not pay the whole order is booked in its own "Deposit" category (income, with its tax share as any payment)
    const depositCategory = (await (await import("@/lib/books-options")).booksOptionNow("booksDepositCategory")) === "deposit" && String((await (await import("@/lib/settings")).getSettings()).depositOn ?? "no") === "yes";
    // Deep check 06:00 (Nov 27): two notices for the same payment at the same moment both passed the "already booked"
    // check (read, then insert) and booked the income twice. The check and the insert now run as one step per order.
    await db.transaction(async (db) => {
    await db.execute(sql`select pg_advisory_xact_lock(hashtext(${"book-payment:" + orderId}))`);
    if (ref) {
      const [dupe] = await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, orderId), eq(schema.bookEntries.ref, ref), eq(schema.bookEntries.source, "auto")));
      if (dupe) return;
    }
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!o) return;
    const total = o.totalCents ?? o.subtotalCents;
    const prior = Number(
      (
        // Deep check A13 (Nov 27, 2026): money refunded on this order is no longer received, so it is owed again.
        // Deep check Nov 29 08:58 D3: a correction (Books > Correct) of one of these payments counts too, so a payment
        // booked twice and corrected is owed again (never a tip or an "overpayment" on the next real payment)
        await db.execute(sql`SELECT coalesce(sum(CASE WHEN kind = 'refund' THEN -amount_cents ELSE amount_cents END), 0)::int AS n FROM book_entries WHERE order_id = ${orderId} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund' OR (kind = 'income' AND corrects_id IN (SELECT id FROM book_entries WHERE order_id = ${orderId} AND kind = 'income' AND source = 'auto')))`)
      ).rows[0]?.n ?? 0,
    );
    const owed = Math.max(0, total - prior);
    // A second charge on an order already paid in full is an overpayment to refund (the Owner is emailed), never a tip
    // Deep check 09:00 P2: money on an order with nothing left on it (total $0: every item was taken) is a refund due too
    const overpayment = owed === 0;
    const toTotal = Math.min(cents, owed);
    // Deep check Nov 30 11:58 B12: each part is counted cumulatively (the share of everything paid so far, less the share
    // already booked), so payments that together pay the order book exactly its tax, delivery and services; rounding
    // each payment on its own booked a cent too much or too little (two payments of $51.01: 768 cents tax for 767)
    const before = Math.max(0, Math.min(prior, total));
    // Deep check Nov 30 11:58 B41: the share is worked out on the order's figures as they are now, less what earlier
    // payments of this order already booked (net of refunds): a service added or Tax exempt ticked after a payment no
    // longer books the new payment's parts from a total that changed (a $100 fee with no tax booked $4.24 of tax).
    // Once the order is paid in full, each part is exactly the order's.
    const booked = (
      await db.execute(sql`SELECT
          coalesce(sum(CASE WHEN kind = 'refund' THEN -tax_cents ELSE tax_cents END), 0)::int AS tax,
          coalesce(sum(CASE WHEN kind = 'refund' THEN 0 ELSE delivery_cents END), 0)::int AS delivery,
          coalesce(sum(CASE WHEN kind = 'refund' THEN 0 ELSE services_cents END), 0)::int AS services
        FROM book_entries WHERE order_id = ${orderId} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund' OR (kind = 'income' AND corrects_id IN (SELECT id FROM book_entries WHERE order_id = ${orderId} AND kind = 'income' AND source = 'auto')))`)
    ).rows[0] as { tax: number; delivery: number; services: number } | undefined;
    let room = toTotal;
    const part = (x: number, already: number) => {
      const target = total > 0 ? Math.round((x * (before + toTotal)) / total) : 0;
      const p = Math.max(0, Math.min(room, target - Number(already ?? 0)));
      room -= p;
      return p;
    };
    // LONG LIST item 2 (Dec 3, 2026): a tax exempt order's payment has no sales tax part, whatever tax the order still shows
    const exempt = Boolean((o as { taxExempt?: boolean }).taxExempt);
    const taxCents = exempt ? 0 : part(o.taxCents, booked?.tax ?? 0);
    const deliveryCents = part(o.deliveryFeeCents, booked?.delivery ?? 0);
    // Custom-amount services (Nov 26, 2026): their own part of the payment, never counted as rental income
    const servicesCents = part(o.servicesCents, booked?.services ?? 0);
    const rentalCents = toTotal - deliveryCents - taxCents - servicesCents;
    const above = overpayment ? 0 : cents - toTotal;
    const splitExtra = extraIsRefund && above > 0;
    const tipCents = splitExtra ? 0 : above;
    await addEntry(
      {
        entryDate: await firstOpenDate(date, db),
        kind: "income",
        category: overpayment ? "Overpayment (refund due)" : depositCategory && prior === 0 && toTotal < owed ? "Deposit" : "Bookings",
        ...(overpayment ? { notes: total > 0 ? "Second payment on an order already paid in full: refund due." : "Payment on an order with nothing left to pay for: refund due." } : {}),
        amountCents: splitExtra ? toTotal : cents,
        rentalCents,
        deliveryCents,
        taxCents,
        tipCents,
        servicesCents,
        method: (METHODS as readonly string[]).includes(method) ? method : (AUTO_METHODS[method] ?? "other"),
        orderId,
        ref: ref ?? null,
        county: countyFor(o.deliveryAddress, extraTowns),
        // Books deep check B-24 (Dec 3, 2026): only a booking ticked Tax exempt is an exempt sale ($0 tax for another
        // reason, like a zone rate of 0%, is a non-taxable sale in the sales tax report)
        taxExempt: Boolean((o as { taxExempt?: boolean }).taxExempt), // tax exempt order (Nov 29, 2026)
        source: "auto",
        // deep check Nov 29 T7: a payment recorded on the booking's invoice keeps the invoice, check number and note
        ...(extra.invoiceId ? { invoiceId: extra.invoiceId } : {}),
        ...(extra.checkNo ? { checkNo: extra.checkNo } : {}),
        ...(extra.party ? { party: extra.party } : {}),
        ...(extra.notes && !overpayment ? { notes: extra.notes } : {}),
      },
      recordedBy,
      db,
    );
    // B-29: the part above the total, owed back to the customer (refund due), as its own entry of the same payment
    if (splitExtra)
      await addEntry(
        {
          entryDate: await firstOpenDate(date, db),
          kind: "income",
          category: "Overpayment (refund due)",
          notes: "Paid above the order total: refund due.",
          amountCents: above,
          method: (METHODS as readonly string[]).includes(method) ? method : (AUTO_METHODS[method] ?? "other"),
          orderId,
          ref: ref ? `${ref}:extra` : null,
          county: countyFor(o.deliveryAddress, extraTowns),
          taxExempt: Boolean((o as { taxExempt?: boolean }).taxExempt),
          source: "auto",
          ...(extra.invoiceId ? { invoiceId: extra.invoiceId } : {}),
          ...(extra.checkNo ? { checkNo: extra.checkNo } : {}),
          ...(extra.party ? { party: extra.party } : {}),
        },
        recordedBy,
        db,
      );
    });
  } catch (e) {
    console.error("books: could not record booking payment", orderId, e);
    await (await import("@/lib/error-log")).logProblem("Books: a payment could not be booked", e, orderId); // O-21
    await booksFailed({ what: "payment", orderId, cents, method, ref: ref ?? null }, e);
  }
}

/** B-45: the staff member who started a card charge on this order in the last 2 hours (null: none, or not a card). */
async function staffWhoStartedCharge(orderId: number, method: string): Promise<number | null> {
  if (method !== "sola") return null;
  const [row] = await db
    .select({ userId: schema.auditLog.userId })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, ["order.staff_card_started", "order.saved_card_charged"]), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), sql`${schema.auditLog.createdAt} > now() - interval '2 hours'`, sql`${schema.auditLog.userId} IS NOT NULL`))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  return row?.userId ?? null;
}

/**
 * Books deep check B-04 (Dec 3, 2026): when the books could not record money (a database hiccup), it was only written
 * to the server log: the payment stayed on the order but not in the books (and the sales tax return). Now an activity
 * log line, and one email to the Owner per order or reference (Owner alerts: "Books could not record a payment").
 * Bookkeeping, Overview lists every order whose payments differ from the books, with a button to record the rest.
 */
export async function booksFailed(x: { what: string; orderId?: number | null; cents: number; method?: string | null; ref?: string | null }, e: unknown) {
  try {
    const error = ((e as Error)?.message ?? String(e)).slice(0, 300);
    const key = x.orderId ? `order:${x.orderId}` : `ref:${x.ref ?? "none"}`;
    const [seen] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "books.record_failed"), eq(schema.auditLog.entityId, key))).limit(1);
    await db.insert(schema.auditLog).values({ action: "books.record_failed", entityType: "books", entityId: key, after: { ...x, error } });
    if (seen) return;
    const { config } = await import("@/lib/config");
    const to = config.adminEmail();
    if (!to) return;
    const { orderNumber } = await import("@/lib/order-number");
    const what = x.orderId ? `order number ${orderNumber(x.orderId)}` : `reference ${x.ref ?? "unknown"}`;
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("books_failed", to, `Hup Up Attractions: the books could not record a ${x.what}`, `The books could not record a ${x.what} of $${(x.cents / 100).toFixed(2)} for ${what}. The money is on the order, but not in the books yet.\n\nError: ${error}\n\nOpen Bookkeeping, Overview, Order Totals Check, and press Record It in the Books Now.\n${config.baseUrl()}/admin/bookkeeping`);
  } catch (err) {
    console.error("books: could not report a books failure", err);
  }
}
const nextOpenDate = (d: string) => `${addDays(`${d.slice(0, 7)}-28`, 5).slice(0, 7)}-01`;

/**
 * The date itself when its month is open, else the 1st of the first open month after it. Deep check 0600 M35
 * (Nov 27, 2026): it used to move one month only, so with two months locked the automatic entry was dropped.
 */
export async function firstOpenDate(date: string, exec: Pick<typeof db, "select"> = db): Promise<string> {
  let d = date;
  for (let i = 0; i < 120 && (await isLocked(d, exec)); i++) d = nextOpenDate(d);
  return d;
}

/** Sales tax county from the delivery address (towns we serve). Unknown addresses are listed as "Orange (check)". */

/**
 * The towns the Owner added (Bookkeeping, Settings); none when not set or not readable. Books deep check B-08
 * (Dec 3, 2026): when the Owner edited the whole list (Books Options, Towns and Their Counties), that list replaces the
 * built-in one (a town can be removed or moved), with the added towns on top.
 */
export async function ownerCountyTowns(): Promise<Record<string, string[]>> {
  try {
    return countyListFor((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  } catch {
    return {};
  }
}

/** NY quarterly sales tax periods (Mar-May, Jun-Aug, Sep-Nov, Dec-Feb), each due the 20th of the next month. An annual
 *  filer (only when New York State assigned it and the accountant said OK, Bookkeeping > Settings) files once for
 *  Mar 1 - Feb 28/29, due Mar 20. */
export type TaxPeriod = { label: string; from: string; to: string; due: string; kind: "quarterly" | "annual" | "monthly" };

/** Books deep check B-22: the sales tax return a date falls in, like "Sep - Nov 2027" (the quarter for monthly filers too). */
export function taxPeriodOf(date: string, frequency: "quarterly" | "annual" | "monthly" = "quarterly") {
  const y = Number(date.slice(0, 4));
  for (const yr of [y, y + 1]) {
    const p = salesTaxPeriods(yr, frequency === "annual" ? "annual" : "quarterly").find((x) => date >= x.from && date <= x.to);
    if (p) return p.label;
  }
  return date.slice(0, 7);
}

export function salesTaxPeriods(year: number, frequency: "quarterly" | "annual" | "monthly" = "quarterly"): TaxPeriod[] {
  const febEnd = (y: number) => (new Date(Date.UTC(y, 2, 0)).getUTCDate() === 29 ? `${y}-02-29` : `${y}-02-28`);
  if (frequency === "annual") return [{ label: `Mar ${year - 1} - Feb ${year}`, from: `${year - 1}-03-01`, to: febEnd(year), due: `${year}-03-20`, kind: "annual" }];
  const quarters: TaxPeriod[] = [
    { label: `Dec ${year - 1} - Feb ${year}`, from: `${year - 1}-12-01`, to: febEnd(year), due: `${year}-03-20`, kind: "quarterly" },
    { label: `Mar - May ${year}`, from: `${year}-03-01`, to: `${year}-05-31`, due: `${year}-06-20`, kind: "quarterly" },
    { label: `Jun - Aug ${year}`, from: `${year}-06-01`, to: `${year}-08-31`, due: `${year}-09-20`, kind: "quarterly" },
    { label: `Sep - Nov ${year}`, from: `${year}-09-01`, to: `${year}-11-30`, due: `${year}-12-20`, kind: "quarterly" },
  ];
  if (frequency !== "monthly") return quarters;
  // Books deep check B-12 (Dec 3, 2026): part-quarterly (monthly) filers also file the first two months of each
  // quarter, each due the 20th of the next month; the quarter's return stays
  const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const out: TaxPeriod[] = [];
  for (const q of quarters) {
    for (let k = 0; k < 2; k++) {
      const at = new Date(`${q.from}T12:00:00Z`);
      at.setUTCMonth(at.getUTCMonth() + k);
      const y = at.getUTCFullYear();
      const mo = at.getUTCMonth();
      const last = new Date(Date.UTC(y, mo + 1, 0)).toISOString().slice(0, 10);
      const due = new Date(Date.UTC(y, mo + 1, 20)).toISOString().slice(0, 10);
      out.push({ label: `${NAMES[mo]} ${y} (part-quarterly)`, from: `${y}-${String(mo + 1).padStart(2, "0")}-01`, to: last, due, kind: "monthly" });
    }
    out.push(q);
  }
  return out;
}

/**
 * Books deep check B-10 (Dec 3, 2026): a due date on a Saturday, Sunday or a government holiday the Owner listed moves
 * to the next business day (Books option, Off to start: today the date stays).
 */
export function nextBusinessDay(iso: string, holidays: Set<string> = new Set()): string {
  let d = iso;
  for (let i = 0; i < 10; i++) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.has(d)) return d;
    d = addDays(d, 1);
  }
  return d;
}

/** "2027-07-05 Independence Day (observed)" per line: the government holidays' dates. */
export function parseGovHolidays(raw: unknown): Set<string> | null {
  const out = new Set<string>();
  for (const line of String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2})(\s+.{0,60})?$/.exec(line);
    if (!m || Number.isNaN(Date.parse(`${m[1]}T12:00:00Z`)) || new Date(`${m[1]}T12:00:00Z`).toISOString().slice(0, 10) !== m[1]) return null;
    out.add(m[1]);
  }
  return out.size > 60 ? null : out;
}

/**
 * Federal and NY estimated income tax due dates for a tax year (the 15th of Apr, Jun, Sep, and Jan of the next year).
 * Books deep check B-07 (Dec 3, 2026), Books option with the accountant's OK: a calendar-year C-Corporation pays on the
 * 15th of Apr, Jun, Sep and Dec of the same year; or no reminders at all.
 */
export function estimatedTaxDates(year: number, schedule: string = "") {
  if (schedule === "off") return [];
  if (schedule === "ccorp")
    return [
      { label: `Q1 ${year}`, due: `${year}-04-15` },
      { label: `Q2 ${year}`, due: `${year}-06-15` },
      { label: `Q3 ${year}`, due: `${year}-09-15` },
      { label: `Q4 ${year}`, due: `${year}-12-15` },
    ];
  return [
    { label: `Q1 ${year}`, due: `${year}-04-15` },
    { label: `Q2 ${year}`, due: `${year}-06-15` },
    { label: `Q3 ${year}`, due: `${year}-09-15` },
    { label: `Q4 ${year}`, due: `${year + 1}-01-15` },
  ];
}

export type Reminder = { kind: "bill" | "sales_tax" | "estimated_tax" | "invoice" | "recurring" | "service" | "backup" | "record"; due: string; label: string; overdue: boolean; cents?: number };

/** What's due soon (or overdue): bills, sales tax returns, estimated tax, overdue invoices, recurring expenses. */
export async function reminders(days: number, today = todayISO()): Promise<Reminder[]> {
  const until = addDays(today, days);
  const out: Reminder[] = [];
  for (const b of await openBills()) {
    if (b.dueDate <= until && b.balanceCents > 0) out.push({ kind: "bill", due: b.dueDate, label: `Bill from ${b.vendor}`, overdue: b.dueDate < today, cents: b.balanceCents });
  }
  for (const i of await openInvoices()) {
    if (i.dueDate < today && i.balanceCents > 0) out.push({ kind: "invoice", due: i.dueDate, label: `Invoice #${i.id} to ${i.customerName} is overdue`, overdue: true, cents: i.balanceCents });
  }
  const y = Number(today.slice(0, 4));
  const bs = await import("@/lib/books-settings");
  const st = await bs.booksSettings();
  const freq = bs.salesTaxFrequency(st);
  const { booksOption } = await import("@/lib/books-options");
  // Books deep check B-07 / B-10: the estimated tax schedule, and due dates moved off weekends and holidays (both Off)
  const schedule = booksOption(st, "booksEstimatedTax");
  const move = booksOption(st, "booksMoveDueDates") === "on";
  const holidays = parseGovHolidays(st.booksGovHolidays) ?? new Set<string>();
  const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const due = (iso: string, label: string) => {
    const d = move ? nextBusinessDay(iso, holidays) : iso;
    if (d === iso) return { due: iso, label };
    const at = new Date(`${d}T12:00:00Z`);
    const was = new Date(`${iso}T12:00:00Z`);
    const why = holidays.has(iso) ? "a holiday" : `a ${WEEKDAY[was.getUTCDay()]}`;
    return { due: d, label: `${label}, due ${WEEKDAY[at.getUTCDay()]}, ${at.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric" })} (the ${was.getUTCDate()}th is ${why})` };
  };
  for (const p of [...salesTaxPeriods(y, freq), ...salesTaxPeriods(y + 1, freq)]) {
    const d = due(p.due, `NY sales tax return for ${p.label}`);
    if (d.due >= today && d.due <= until) out.push({ kind: "sales_tax", due: d.due, label: d.label, overdue: false });
  }
  for (const e of [...estimatedTaxDates(y - 1, schedule), ...estimatedTaxDates(y, schedule)]) {
    const d = due(e.due, `Estimated tax payment ${e.label}`);
    if (d.due >= today && d.due <= until) out.push({ kind: "estimated_tax", due: d.due, label: d.label, overdue: false });
  }
  for (const r of await db.select().from(schema.bookRecurring).where(eq(schema.bookRecurring.active, true))) {
    if (r.nextDate <= until) out.push({ kind: "recurring", due: r.nextDate, label: `${r.vendor} (${r.frequency})`, overdue: r.nextDate < today, cents: r.amountCents });
  }
  // Books Spec P0-11: the quarterly backup restore test (only while its reminder is on)
  if (booksOption(st, "booksRestoreTest") === "quarterly") {
    const last = String(booksOption(st, "booksRestoreTestedOn") ?? "").trim();
    const next = /^\d{4}-\d{2}-\d{2}$/.test(last) ? addDays(last, 91) : today;
    if (next <= until) out.push({ kind: "backup", due: next, label: last ? `Backup restore test (last one ${last})` : "Backup restore test (none recorded yet)", overdue: next < today });
  }
  // Books Spec Phase 0: paid service trials ending and renewals (only while the register is shown)
  for (const s of await (await import("@/lib/paid-services")).serviceReminders(today)) out.push({ kind: "service", ...s });
  // Books Spec P2-60: policies and permits ending, and follow-ups (only while Books Records is shown)
  for (const r of await (await import("@/lib/books-records")).recordReminders(today, until)) out.push({ kind: "record", ...r });
  // Books Spec P4-17: supplies at or below their reorder point (only while Supplies Stock is shown)
  for (const r of await (await import("@/lib/books-supplies")).lowStockReminders(today)) out.push({ kind: "record", ...r });
  // Books Spec P2-20: chargeback proof due within 7 days and not sent (only while Chargeback Cases is on)
  for (const r of await (await import("@/lib/books-chargeback-cases")).caseReminders(today)) out.push({ kind: "record", ...r });
  // Books Spec P2-27: tax exempt bookings soon with a missing or old certificate (only while the check is set)
  for (const r of await (await import("@/lib/books-exempt-review")).exemptReminders(today)) out.push({ kind: "record", ...r });
  for (const r of await (await import("@/lib/books-milestones")).milestoneReminders(today)) out.push({ kind: "record", ...r }); // P2-12
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** Issued customer invoices (not quotes, drafts or credit notes), with payments and credit notes applied. */
export async function openInvoices(asOf?: string) {
  // Deep check Nov 29 08:58 D5: with asOf (the balance sheet of a past date), only invoices issued by then, and only the
  // payments and credit notes dated by then, count
  const inv = (await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.status, "open"))).filter((i) => i.kind === "invoice" && i.manualStatus !== "written_off" && (!asOf || i.issueDate <= asOf));
  const paid = await invoicePaidCents(inv.map((i) => i.id), asOf);
  const credits = await creditsFor(inv.map((i) => i.id), asOf);
  // Deep check Nov 30 11:58 B43: an invoice made from a booking is owed only what the booking still costs: nothing once
  // the booking is cancelled (its refund already lowered "received", so a cancelled and refunded booking showed its
  // whole total as owed in money owed to you, the balance sheet and the overdue reminders), and never more than the
  // booking's total now (Tax exempt ticked, an item taken off)
  const orderIds = [...new Set(inv.map((i) => i.orderId).filter((x): x is number => x != null))];
  const ords = orderIds.length ? await db.select({ id: schema.orders.id, status: schema.orders.status, total: schema.orders.totalCents, sub: schema.orders.subtotalCents }).from(schema.orders).where(inArray(schema.orders.id, orderIds)) : [];
  const byId = new Map(ords.map((o) => [o.id, o]));
  return inv.map((i) => {
    const p = paid.get(i.id) ?? 0;
    const c = credits.get(i.id) ?? 0;
    const o = i.orderId != null ? byId.get(i.orderId) : undefined;
    const owed = invoiceOwed(i.amountCents, p, c, o);
    return { ...i, paidCents: p, creditCents: c, balanceCents: owed - p - c };
  });
}

/**
 * What an invoice is owed (B43): its total; one made from a booking, never more than the booking's total now, and
 * nothing more once the booking is cancelled. One rule for money owed to you, the aging report, the reminders, and
 * (Books audit Dec 2, 2026) the Invoices list and the invoice page, which showed a cancelled booking's invoice as owed.
 */
export function invoiceOwed(amountCents: number, paidCents: number, creditCents: number, o?: { status: string; total: number | null; sub: number }) {
  if (!o) return amountCents;
  return o.status === "CANCELLED" ? Math.min(amountCents, paidCents + creditCents) : Math.min(amountCents, o.total ?? o.sub);
}
/** The bookings behind these invoices, for invoiceOwed. */
export async function ordersForInvoices(orderIds: (number | null)[]) {
  const ids = [...new Set(orderIds.filter((x): x is number => x != null))];
  const ords = ids.length ? await db.select({ id: schema.orders.id, status: schema.orders.status, total: schema.orders.totalCents, sub: schema.orders.subtotalCents }).from(schema.orders).where(inArray(schema.orders.id, ids)) : [];
  return new Map(ords.map((o) => [o.id, o]));
}

/**
 * Money received on each invoice, less refunds. Deep check Nov 29 05:58 (S48 second half): an invoice made from a booking
 * also counts that booking's own payments and refunds (booked by the order, with no invoice of their own), the same rule
 * as the invoice page (`docDetail`), so the invoice list, money owed to you, the aging report and the overdue reminders
 * no longer show a paid booking's invoice as owed. A credit note or quote counts only its own entries.
 */
export async function invoicePaidCents(ids: number[], asOf?: string) {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  const rows = (
    await db.execute(sql`SELECT i.id, sum(CASE WHEN e.kind = 'refund' THEN -e.amount_cents ELSE e.amount_cents END)::int AS cents
      FROM book_invoices i
      JOIN book_entries e ON e.invoice_id = i.id
        OR (i.kind = 'invoice' AND i.order_id IS NOT NULL AND e.order_id = i.order_id AND e.kind IN ('income', 'refund')
            AND (e.invoice_id IS NULL OR e.invoice_id IN (SELECT v.id FROM book_invoices v WHERE v.order_id = i.order_id AND v.kind = 'invoice' AND v.status = 'void'))) -- D7: moved from a replaced invoice
      WHERE i.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})${asOf ? sql` AND e.entry_date <= ${asOf}::date` : sql``} GROUP BY 1`)
  ).rows as { id: number; cents: number }[];
  for (const r of rows) m.set(Number(r.id), Number(r.cents));
  return m;
}

/** Credit notes issued against invoices (Bookkeeping spec 3.1). */
export async function creditsFor(ids: number[], asOf?: string) {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  const rows = (
    await db.execute(sql`SELECT related_invoice_id AS id, sum(amount_cents)::int AS cents FROM book_invoices WHERE kind = 'credit_note' AND status = 'open' AND related_invoice_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})${asOf ? sql` AND issue_date <= ${asOf}::date` : sql``} GROUP BY 1`)
  ).rows as { id: number; cents: number }[];
  for (const r of rows) m.set(Number(r.id), Number(r.cents));
  return m;
}

export async function openBills(asOf?: string) {
  const bills = (await db.select().from(schema.bookBills).where(eq(schema.bookBills.status, "open"))).filter((b) => !asOf || b.billDate <= asOf); // D5
  const paid = await paidBy("bill_id", bills.map((b) => b.id), asOf);
  // Q15 (built, Off to start): supplier credits taken off their bill (none unless the Owner turned them on)
  const credits = await (await import("@/lib/books-bill-credits")).creditsByBill(bills.map((b) => b.id), asOf);
  return bills.map((b) => ({ ...b, paidCents: paid.get(b.id) ?? 0, creditCents: credits.get(b.id) ?? 0, balanceCents: b.amountCents - (paid.get(b.id) ?? 0) - (credits.get(b.id) ?? 0) }));
}

async function paidBy(col: "invoice_id" | "bill_id", ids: number[], asOf?: string) {
  const m = new Map<number, number>();
  if (!ids.length) return m;
  const rows = (
    // Deep check A6 (Nov 27, 2026): a refund linked to an invoice is money given back, so it lowers what was received
    await db.execute(sql`SELECT ${sql.raw(col)} AS id, sum(CASE WHEN ${col === "invoice_id" ? sql`kind = 'refund'` : sql`false`} THEN -amount_cents ELSE amount_cents END)::int AS cents FROM book_entries WHERE ${sql.raw(col)} IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})${asOf ? sql` AND entry_date <= ${asOf}::date` : sql``} GROUP BY 1`)
  ).rows as { id: number; cents: number }[];
  for (const r of rows) m.set(Number(r.id), Number(r.cents));
  return m;
}

/** Aging buckets by days past due: current, 1-30, 31-60, 61-90, 90+ (item 72: the days come from Bookkeeping > Settings). */
export function agingBucket(due: string, today = todayISO(), edges: number[] = DEFAULT_AGING_DAYS): string {
  const days = Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000);
  return bucketFor(days, edges);
}

/** Next date of a recurring expense. */
export function nextRecurring(date: string, frequency: string, anchorDay?: number) {
  const d = new Date(`${date}T12:00:00Z`);
  if (frequency === "weekly") {
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  }
  // Deep check 0600 M29 (Nov 27, 2026): monthly, quarterly and yearly keep their own day of the month (the day the
  // expense was first set for), or the month's last day when the month is shorter: Jan 31, Feb 28, Mar 31 (it used to
  // run over into the next month and drift: Jan 31, Mar 3)
  const months = frequency === "quarterly" ? 3 : frequency === "yearly" ? 12 : 1;
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(total / 12);
  const m = total % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : d.getUTCDate(), last);
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The day of the month a recurring expense was first set for (from its "added" record), for nextRecurring. */
export async function recurringAnchorDay(recurringId: number): Promise<number | undefined> {
  const [row] = (await db.execute(sql`SELECT after->>'nextDate' AS d FROM audit_log WHERE action = 'books.recurring_added' AND entity_id = ${String(recurringId)} ORDER BY id LIMIT 1`)).rows as { d: string | null }[];
  const day = row?.d ? Number(String(row.d).slice(8, 10)) : NaN;
  return Number.isFinite(day) && day > 0 ? day : undefined;
}

/**
 * Bank or card statement CSV -> lines. Finds the date, description and amount columns by their headers
 * (Amount, or Debit/Credit, or Withdrawal/Deposit). Dates as MM/DD/YYYY or YYYY-MM-DD.
 */
/**
 * Books Spec P1-20 (Dec 3, 2026), with Books Options "Bank File Details" on (`details`): lines whose Status column says
 * pending are left out (they come again once posted; counted in `pendingSkipped`), the posting date column is used when
 * the file has one next to the transaction date, and the bank's own transaction ID (a Reference, Transaction ID or
 * Check Number column) is kept at the end of the description, as OFX files already do.
 */
export function parseStatementCsv(text: string, details = false): { lineDate: string; description: string; amountCents: number }[] & { pendingSkipped?: number } {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdrawal|deposit/i.test(c)));
  if (hi < 0) throw new BooksError("Couldn't find the Date and Amount columns in that file.");
  const h = rows[hi].map((c) => c.trim().toLowerCase());
  const col = (re: RegExp) => h.findIndex((c) => re.test(c));
  const postCol = details ? col(/^post(ed|ing)? ?date$/) : -1;
  const di = postCol >= 0 ? postCol : col(/date/);
  const statusCol = details ? col(/^(status|transaction status|state)$/) : -1;
  const idCol = details ? col(/^(reference( number| no\.?| #)?|transaction id|fitid|check( number| no\.?| #|num)?|check or slip #|bank id)$/) : -1;
  let pendingSkipped = 0;
  // Deep check Nov 30 03:00 Z10: the description is looked for in this order and never a date column (a Chase card file's
  // "Transaction Date" was taken as the description); the single Amount column is never a Debit / Credit Amount column
  // (with "Debit Amount" and "Credit Amount" the debit was read as money in)
  const desc = [/description/, /memo/, /payee/, /details/, /name/, /transaction/].map((re) => h.findIndex((c) => re.test(c) && !/date/.test(c))).find((i) => i >= 0) ?? -1;
  const amt = h.findIndex((c) => /amount/.test(c) && !/debit|credit|withdrawal|deposit/.test(c));
  const debit = col(/debit|withdrawal/);
  const credit = col(/credit|deposit/);
  const out: { lineDate: string; description: string; amountCents: number }[] = [];
  for (const r of rows.slice(hi + 1)) {
    if (statusCol >= 0 && /pending/i.test(r[statusCol] ?? "") && toIso(r[col(/date/)])) {
      pendingSkipped++;
      continue;
    }
    const date = toIso(r[di]);
    if (!date) continue;
    let cents: number | null = null;
    if (amt >= 0 && debit < 0 && credit < 0) cents = parseMoney(paren(r[amt]));
    else {
      const dr = debit >= 0 ? parseMoney(paren(r[debit] || "0")) ?? 0 : 0;
      const cr = credit >= 0 ? parseMoney(paren(r[credit] || "0")) ?? 0 : 0;
      cents = amt >= 0 && r[amt]?.trim() ? parseMoney(paren(r[amt])) : cr - Math.abs(dr);
    }
    if (cents === null || cents === 0) continue;
    const ref = idCol >= 0 ? (r[idCol] ?? "").trim().slice(0, 60) : "";
    const description = `${(desc >= 0 ? r[desc] : r.filter((_, i) => i !== di && i !== amt).join(" ")).trim().slice(0, 300 - (ref ? ref.length + 6 : 0))}${ref ? ` (ID ${ref})` : ""}`;
    assertNoCardNumber(description);
    out.push({ lineDate: date, description, amountCents: cents });
  }
  return Object.assign(out, details ? { pendingSkipped } : {});
}
const paren = (s: string | undefined) => {
  const t = (s ?? "").trim();
  return /^\(.*\)$/.test(t) ? `-${t.slice(1, -1)}` : t;
};
function toIso(s: string | undefined) {
  const t = (s ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
}
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"', i++);
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") (row.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) (row.push(cell), out.push(row));
  return out;
}

/** Books deep check B-16 (Dec 3, 2026): no Sola rate set (both 0) = every estimated fee shows $0. */
export const solaRateMissing = (s: { solaFeePercent?: unknown; solaFeeCents?: unknown }) => !(Number(s.solaFeePercent) || 0) && !(Number(s.solaFeeCents) || 0);
export const SOLA_RATE_MISSING = "Sola fee rate not set: card fees show $0. Set the percent and the per-payment amount under Settings, or add each month's fees from the Sola statement.";

/** The last day of a month ("2027-02" -> "2027-02-28"). */
export const monthEnd = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * Books deep check B-16: one month's Sola fees from the statement, as one processor fee dated the month's last day
 * (ref sola-fees:YYYY-MM). Once a month: a second one is refused until the first is corrected (cancelled out).
 */
export async function addMonthlySolaFees(month: string, cents: number, fileId: number | null, userId: number | null) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BooksError("Choose the month of the statement.");
  if (!Number.isInteger(cents) || cents <= 0) throw new BooksError("Enter the total fees on the statement, for example 84.37.");
  const ref = `sola-fees:${month}`;
  const same = await db.select({ id: schema.bookEntries.id, correctsId: schema.bookEntries.correctsId }).from(schema.bookEntries).where(eq(schema.bookEntries.ref, ref));
  const corrected = new Set(same.map((e) => e.correctsId).filter((x): x is number => x != null));
  const live = same.find((e) => e.correctsId == null && !corrected.has(e.id));
  if (live) throw new BooksError(`The Sola fees for ${month} are already in the books (entry number ${live.id}). Correct that entry first to enter them again.`);
  return addEntry({ entryDate: monthEnd(month), kind: "processor_fee", category: "Sola fees", amountCents: cents, method: "sola", ref, notes: "Sola monthly statement", fileId, source: "manual" }, userId);
}

/** Books deep check B-17: how Sola deposits are matched (Books Options); nothing set = today (exact, one day). */
export type SolaMatch = { toleranceCents?: number; batchDays?: number };
export function solaMatchOptions(st: Record<string, unknown>): SolaMatch {
  const tol = String(st.booksSolaMatchTolerance ?? "").trim();
  const cents = tol ? Math.round(Number(tol) * 100) : 0;
  const days = Number(String(st.booksSolaBatchDays ?? "").trim() || 1);
  return { toleranceCents: Number.isFinite(cents) && cents > 0 && cents <= 5000 ? cents : 0, batchDays: [1, 2, 3].includes(days) ? days : 1 };
}

/**
 * B-17: a Sola deposit matched within the tolerance for less than the estimate: the difference, as a Sola fee the
 * Owner adds with one click (once per bank line; the amount is read again from the matched payments).
 */
export async function solaDifference(lineId: number, feePercent: string, feeCents: string) {
  const [l] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, lineId));
  if (!l || l.status !== "matched" || !String(l.matchNote ?? "").startsWith("Sola deposit")) return 0;
  const es = l.matchedEntryIds.length ? await db.select().from(schema.bookEntries).where(inArray(schema.bookEntries.id, l.matchedEntryIds)) : [];
  const net = es.reduce((s, e) => s + (e.kind === "refund" ? -e.amountCents : e.amountCents - solaFee(e.amountCents, feePercent, feeCents)), 0);
  return Math.max(0, net - l.amountCents);
}

export async function addSolaDifference(lineId: number, feePercent: string, feeCents: string, userId: number | null) {
  const diff = await solaDifference(lineId, feePercent, feeCents);
  if (diff <= 0) throw new BooksError("This deposit has no difference to add.");
  const ref = `sola-diff:${lineId}`;
  const [dupe] = await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(eq(schema.bookEntries.ref, ref));
  if (dupe) throw new BooksError(`The difference is already in the books (entry number ${dupe.id}).`);
  const [l] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, lineId));
  return addEntry({ entryDate: l.lineDate, kind: "processor_fee", category: "Sola fees", amountCents: diff, method: "sola", ref, notes: "Sola deposit less than the estimate", source: "manual" }, userId);
}

/** Estimated Sola fee for a card payment, from the Owner's rate in Settings. */
export function solaFee(cents: number, percent: string, fixedCents: string) {
  const p = Number(percent) || 0;
  const f = Number(fixedCents) || 0;
  return Math.round((cents * p) / 100) + f;
}

/**
 * Match unmatched statement lines to the books: a line matches entries with the same signed amount within 5 days (item
 * 72: the days come from Bookkeeping > Settings),
 * or (money in) the net of the Sola payments made 0-4 days before it (one batch deposit).
 */
export async function autoMatch(feePercent: string, feeCents: string, matchDays = 5, sola: SolaMatch = {}) {
  const lines = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "unmatched"));
  if (!lines.length) return 0;
  const tolerance = Math.max(0, Math.round(sola.toleranceCents ?? 0));
  const batchDays = Math.min(3, Math.max(1, Math.round(sola.batchDays ?? 1)));
  // Books deep check B-17 (Dec 3, 2026): only entries from 60 days before the earliest unmatched line (it read the
  // whole table every time)
  const earliest = lines.reduce((m, l) => (l.lineDate < m ? l.lineDate : m), lines[0].lineDate);
  const since = new Date(Date.parse(`${earliest}T12:00:00Z`) - (60 + matchDays) * 86_400_000).toISOString().slice(0, 10);
  // Books audit Dec 2, 2026: an entry that was corrected (cancelled out) and its correction are never a bank line's
  // match: a payment booked twice and corrected matched the line to the cancelled copy, leaving the real one unmatched
  const all = await db.select().from(schema.bookEntries).where(gte(schema.bookEntries.entryDate, since));
  const corrected = new Set(all.filter((e) => e.correctsId != null).map((e) => e.correctsId!));
  const entries = all.filter((e) => e.correctsId == null && !corrected.has(e.id));
  const used = new Set<number>();
  for (const l of await db.select().from(schema.bookBankLines).where(inArray(schema.bookBankLines.status, ["matched"]))) for (const id of l.matchedEntryIds) used.add(id);
  // Books deep check B-33 (Dec 3, 2026): with cash and checks tracked until deposited, a bank deposit line matches the
  // deposit the Owner recorded (its total, near its date), with every cash and check entry in it
  const D = await import("@/lib/books-deposits");
  const deposits = (await D.trackDepositsFrom()) ? await D.depositsWithEntries(since) : [];
  let n = 0;
  for (const l of lines) {
    const near = (d: string, before: number, after: number) => {
      const diff = (Date.parse(l.lineDate) - Date.parse(d)) / 86_400_000;
      return diff >= -after && diff <= before;
    };
    const dep = l.amountCents > 0 ? deposits.find((d) => d.totalCents === l.amountCents && d.entryIds.length > 0 && d.entryIds.every((i) => !used.has(i)) && near(d.depositDate, matchDays, matchDays)) : undefined;
    const one = dep ? undefined : entries.find((e) => !used.has(e.id) && signed(e.kind, e.amountCents) === l.amountCents && near(e.entryDate, matchDays, matchDays));
    let ids: number[] = [];
    let note = "";
    if (dep) {
      ids = dep.entryIds;
      note = `Bank deposit of ${dep.depositDate} (${dep.entryIds.length} cash and check payment${dep.entryIds.length === 1 ? "" : "s"})`;
    } else if (one) {
      ids = [one.id];
      note = `${KIND_LABEL[one.kind as EntryKind] ?? one.kind} #${one.id}`;
    } else if (l.amountCents > 0) {
      const isSola = (e: { method: string | null }) => e.method === "sola" || e.method === "sola_phonepay";
      const sola = entries.filter((e) => !used.has(e.id) && isSola(e) && (e.kind === "income" || (batchDays > 1 || tolerance > 0 ? e.kind === "refund" : false)) && near(e.entryDate, 4 + batchDays - 1, 0));
      const days = [...new Set(sola.map((e) => e.entryDate))].sort();
      // B-17: a batch can cover 1 to 3 days (1 = today: one day), refunds in it come off; exact matches first, then
      // the closest within the tolerance ($0 = today: exact only)
      let best: { group: typeof sola; first: string; last: string; diff: number } | null = null;
      for (const first of days) {
        const end = new Date(Date.parse(`${first}T12:00:00Z`) + (batchDays - 1) * 86_400_000).toISOString().slice(0, 10);
        const group = sola.filter((e) => e.entryDate >= first && e.entryDate <= end);
        if (!group.some((e) => e.kind === "income")) continue;
        const net = group.reduce((s, e) => s + (e.kind === "refund" ? -e.amountCents : e.amountCents - solaFee(e.amountCents, feePercent, feeCents)), 0);
        const diff = net - l.amountCents;
        if (Math.abs(diff) <= tolerance && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { group, first, last: group.reduce((m, e) => (e.entryDate > m ? e.entryDate : m), first), diff };
        if (best?.diff === 0) break;
      }
      if (best) {
        const pays = best.group.filter((e) => e.kind === "income").length;
        const refunds = best.group.length - pays;
        ids = best.group.map((e) => e.id);
        note = `Sola deposit for ${pays} payment${pays === 1 ? "" : "s"}${refunds ? ` and ${refunds} refund${refunds === 1 ? "" : "s"}` : ""} on ${best.first === best.last ? best.first : `${best.first} to ${best.last}`}`;
        if (best.diff > 0) note += ` (${formatMoney(best.diff)} less than the estimate)`;
        else if (best.diff < 0) note += ` (${formatMoney(-best.diff)} more than the estimate)`;
      }
    }
    if (ids.length) {
      ids.forEach((i) => used.add(i));
      await db.update(schema.bookBankLines).set({ status: "matched", matchedEntryIds: ids, matchNote: note }).where(eq(schema.bookBankLines.id, l.id));
      n++;
    }
  }
  return n;
}

/**
 * An automatic money-out line (Stripe refund or Stripe fee). Kept once per reference; a locked month moves it to the
 * next open month (as booking payments do). Never throws into the payment flow.
 */
export async function recordAutoMoneyOut(input: { kind: "refund" | "processor_fee"; amountCents: number; taxCents?: number; category: string; method: string; orderId?: number | null; ref: string; date?: string; notes?: string }) {
  try {
    if (input.amountCents <= 0) return;
    const [dupe] = await db.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.ref, input.ref), eq(schema.bookEntries.kind, input.kind), eq(schema.bookEntries.source, "auto")));
    if (dupe) return;
    const date = input.date ?? todayISO();
    // Deep check 06:00 (Nov 27): a refund on a tax-exempt order is an exempt sale given back (never negative taxable
    // sales), in the order's county, the same as the payment it gives back
    let orderTax: { taxExempt?: boolean; county?: string } = {};
    if (input.kind === "refund" && input.orderId) {
      const [o] = await db.select({ taxCents: schema.orders.taxCents, subtotalCents: schema.orders.subtotalCents, deliveryAddress: schema.orders.deliveryAddress, taxExempt: schema.orders.taxExempt }).from(schema.orders).where(eq(schema.orders.id, input.orderId));
      if (o) orderTax = { taxExempt: o.taxExempt, county: countyFor(o.deliveryAddress, await ownerCountyTowns()) }; // B-24
    }
    await addEntry(
      { entryDate: await firstOpenDate(date), kind: input.kind, category: input.category, amountCents: input.amountCents, ...(input.taxCents ? { taxCents: input.taxCents } : {}), ...orderTax, method: input.method, orderId: input.orderId ?? null, ref: input.ref, notes: input.notes ?? null, source: "auto" },
      null,
    );
  } catch (e) {
    console.error("books: could not record", input.kind, input.ref, e);
    await booksFailed({ what: input.kind === "refund" ? "refund" : "card fee", orderId: input.orderId ?? null, cents: input.amountCents, method: input.method, ref: input.ref }, e);
  }
}
