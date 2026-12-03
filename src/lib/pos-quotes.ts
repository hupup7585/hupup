import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { BookingQuote } from "@/lib/order-pricing";
import type { LineInput } from "@/lib/invoices";

/**
 * New plan WF-4.4-7 / WF-4.4-8 (Website-First, Dec 3, 2026): Save as Quote on New Booking, behind the Owner's switch
 * posQuotesOn (default Off = no button, as today). Saving makes a Books quote (a draft, never sent by itself) with the
 * same lines a booking's invoice gets, and a version row with what staff typed, so the quote opens again on New Booking.
 * Saving it again adds the next version and a new Books quote; the earlier Books quote is voided with a note (never
 * deleted). A quote that already became an invoice is not changed. A quote holds no stock and charges nothing.
 */
export const posQuotesOn = (s: Record<string, unknown>) => s.posQuotesOn === true;

export class QuoteError extends Error {}

/** What staff typed on New Booking, as saved on each version (opened again with /admin/pos?quote=ID). */
export type QuoteForm = {
  date: string;
  items: Record<string, number>;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  thuSun: boolean;
  taxExempt: boolean;
  setup: boolean;
};

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Checks and tidies the form (whole numbers 1 to 99 per item, a name, a real date). */
export function parseQuoteForm(raw: Partial<Record<keyof QuoteForm, unknown>>): QuoteForm {
  const date = String(raw.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) throw new QuoteError("Pick an event date.");
  const items: Record<string, number> = {};
  for (const [id, n] of Object.entries((raw.items ?? {}) as Record<string, unknown>)) {
    const q = Number(n);
    if (q === 0) continue;
    if (!/^\d{1,9}$/.test(id) || !Number.isInteger(q) || q < 1 || q > 99) throw new QuoteError("Each quantity must be a whole number from 1 to 99.");
    items[id] = q;
  }
  if (!Object.keys(items).length) throw new QuoteError("Add at least one item.");
  const name = str(raw.name, 120);
  if (!name) throw new QuoteError("Enter the customer's name.");
  return { date, items, name, phone: str(raw.phone, 30), email: str(raw.email, 200), address: str(raw.address, 300), notes: String(raw.notes ?? "").trim().slice(0, 2000), thuSun: raw.thuSun === true, taxExempt: raw.taxExempt === true, setup: raw.setup === true };
}

type Priced = BookingQuote & { setup?: { name: string; cents: number }; discountCents?: number };

/** The Books quote's lines from the New Booking price (the same words as a booking's invoice). */
export async function quoteLines(form: QuoteForm, priced: Priced): Promise<{ lines: LineInput[]; discountCents: number; taxCents: number }> {
  const { loadWords, word } = await import("@/lib/customer-words");
  const { itemDisplayName } = await import("@/lib/item-name");
  const { lineDate, extraLineLabel } = await import("@/lib/second-day");
  const { writtenShabbos } = await import("@/lib/written-shabbos");
  await loadWords();
  const day = lineDate(form.date);
  const lines: LineInput[] = (priced.lines ?? []).map((l) => ({ description: word("invoice.rentalLine", { item: itemDisplayName(l.category, l.name), date: day }), qty: l.qty, unitCents: l.unitPriceCents, productId: l.productId, detail: day, lineKind: "item" as const }));
  if (!lines.length) throw new QuoteError("None of these items could be priced. Check the items.");
  // an offer that adds to the rentals (Mutze Shabbes, Thursday to Sunday) is its own line, as on a booking's invoice
  if (priced.offerCents < 0) lines.push({ description: writtenShabbos(extraLineLabel(priced.offerNote)), qty: 1, unitCents: -priced.offerCents });
  if (priced.deliveryCents) lines.push({ description: word("receipt.delivery"), qty: 1, unitCents: priced.deliveryCents, lineKind: "delivery" });
  if (priced.setup && priced.setup.cents > 0) lines.push({ description: priced.setup.name, qty: 1, unitCents: priced.setup.cents });
  const discountCents = Math.max(0, priced.offerCents) + Math.max(0, priced.discountCents ?? 0);
  return { lines, discountCents, taxCents: form.taxExempt ? 0 : Math.max(0, priced.taxCents ?? 0) };
}

export async function versionsOf(quoteId: number) {
  return db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.quoteId, quoteId)).orderBy(desc(schema.posQuoteVersions.version));
}

/**
 * Saves a version: quoteId null = a new quote (version 1). Returns the version row and the Books quote's number.
 */
export async function saveQuoteVersion(form: QuoteForm, priced: Priced, quoteId: number | null, userId: number | null) {
  const { createDoc } = await import("@/lib/invoices");
  const { toE164 } = await import("@/lib/phone");
  const prev = quoteId ? (await versionsOf(quoteId))[0] : undefined;
  if (quoteId && !prev) throw new QuoteError("That quote is not on the list.");
  const [prevDoc] = prev?.bookInvoiceId ? await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, prev.bookInvoiceId)).limit(1) : [];
  if (prevDoc && prevDoc.kind === "quote" && prevDoc.relatedInvoiceId) throw new QuoteError(`Quote ${prevDoc.number} already became an invoice. Save it as a new quote instead.`);
  const { lines, discountCents, taxCents } = await quoteLines(form, priced);
  const phone = form.phone ? toE164(form.phone) : null;
  const customerId = phone ? ((await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1))[0]?.id ?? null) : null;
  const doc = await createDoc(
    { kind: "quote", customerName: form.name, customerId, customerEmail: form.email || null, customerPhone: phone, billingAddress: form.address || null, issueDate: (await import("@/lib/dates")).todayISO(), lines, discountCents, taxCents, taxExempt: form.taxExempt },
    userId,
  );
  const version = (prev?.version ?? 0) + 1;
  // Audit (Dec 3, 2026): two saves of the same quote at once both get the next version number; the second is refused
  // by the database. Its Books draft is voided with a note (never deleted) and staff get a plain message.
  let row: typeof schema.posQuoteVersions.$inferSelect;
  try {
    [row] = await db
      .insert(schema.posQuoteVersions)
      .values({ quoteId: quoteId ?? null, version, bookInvoiceId: doc.id, eventDate: form.date, customerName: form.name, customerPhone: phone, form: form as unknown as Record<string, unknown>, totalCents: doc.amountCents, createdBy: userId })
      .returning();
  } catch (e) {
    const x = e as { code?: string; cause?: { code?: string } };
    if ((x.code ?? x.cause?.code) !== "23505") throw e;
    await db.update(schema.bookInvoices).set({ status: "void", notes: `Void: Saved twice at once; version ${version} was already saved` }).where(eq(schema.bookInvoices.id, doc.id));
    throw new QuoteError(`Version ${version} of this quote was just saved by someone else. Open the quote again from Saved Quotes.`);
  }
  const id = quoteId ?? row.id;
  if (!quoteId) await db.update(schema.posQuoteVersions).set({ quoteId: id }).where(eq(schema.posQuoteVersions.id, row.id));
  // the earlier version's Books quote is replaced: voided with a note, never deleted (as a replaced invoice is)
  if (prevDoc && prevDoc.kind === "quote" && prevDoc.status !== "void") {
    const note = `Void: Replaced by version ${version} of this quote (${doc.number})`;
    await db.update(schema.bookInvoices).set({ status: "void", notes: sql`${note} || CASE WHEN COALESCE(${schema.bookInvoices.notes}, '') = '' THEN '' ELSE ${"\n"} || ${schema.bookInvoices.notes} END` }).where(eq(schema.bookInvoices.id, prevDoc.id));
  }
  await db.insert(schema.auditLog).values({ userId, action: "pos.quote_saved", entityType: "pos_quote", entityId: String(id), after: { version, bookInvoiceId: doc.id, number: doc.number, totalCents: doc.amountCents, replaced: prevDoc?.number ?? null } });
  return { quoteId: id, version, bookInvoiceId: doc.id, number: doc.number, totalCents: doc.amountCents };
}

/** The latest version of the newest quotes (for the list on New Booking), with each one's Books quote state. */
export async function recentQuotes(limit = 20) {
  const latest = await db
    .select()
    .from(schema.posQuoteVersions)
    .where(sql`${schema.posQuoteVersions.version} = (SELECT max(v.version) FROM pos_quote_versions v WHERE v.quote_id = ${schema.posQuoteVersions.quoteId})`)
    .orderBy(desc(schema.posQuoteVersions.createdAt), desc(schema.posQuoteVersions.id))
    .limit(limit);
  const docIds = latest.map((v) => v.bookInvoiceId).filter((x): x is number => x !== null);
  const docs = docIds.length ? await db.select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number, status: schema.bookInvoices.status, relatedInvoiceId: schema.bookInvoices.relatedInvoiceId }).from(schema.bookInvoices).where(inArray(schema.bookInvoices.id, docIds)) : [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  return latest.map((v) => ({ ...v, doc: v.bookInvoiceId ? (byId.get(v.bookInvoiceId) ?? null) : null }));
}

/** The latest version's form, to open the quote again on New Booking (null = no such quote). */
export async function quotePrefill(quoteId: number): Promise<{ quoteId: number; version: number; form: QuoteForm } | null> {
  const [v] = await db.select().from(schema.posQuoteVersions).where(and(eq(schema.posQuoteVersions.quoteId, quoteId))).orderBy(desc(schema.posQuoteVersions.version)).limit(1);
  if (!v) return null;
  try {
    return { quoteId, version: v.version, form: parseQuoteForm(v.form as Partial<Record<keyof QuoteForm, unknown>>) };
  } catch {
    return null;
  }
}
