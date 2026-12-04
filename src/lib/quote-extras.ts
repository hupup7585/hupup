import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, quotes), next to Quote Tools (src/lib/quote-tools.ts):
 * - A425 quoteExpiryListOn: every open quote with an end date still to come, soonest first.
 * - A427 quoteHoldsInquiryOn: a quote holds a website inquiry (staff_entries "doc_quote_inquiry"), shown on both.
 * - A430 eventPlanFormOn: the customer sends event details from their own quote link (staff_entries "doc_event_plan").
 *   Saved for staff to review only: an order is never changed by it. The customer words are drafts.
 * Each switch Off = nothing here shows, exactly as today. Nothing is sent, charged or deleted.
 */
type St = Record<string, unknown> | null | undefined;
type Who = { userId: number | null; role: string };
export const quoteExpiryListOn = (st: St) => st?.quoteExpiryListOn === true;
export const quoteHoldsInquiryOn = (st: St) => st?.quoteHoldsInquiryOn === true;
export const eventPlanFormOn = (st: St) => st?.eventPlanFormOn === true;
export class QuoteExtraError extends Error {}
const office = (w: Who) => {
  if (w.role === "delivery") throw new QuoteExtraError("Not allowed.");
};

/* ---------------------------------------------------------------- A425 */

/** Open quotes (not turned into an invoice, not accepted, declined or expired) whose end date is today or later, soonest first.
 * The end date is Quote Tools' (days from the send) or, with Books "Quotes Expire" on its due date, the due date. */
export async function upcomingExpirations(st: St, dueDateRule: boolean, today = todayISO()) {
  const { expiryOf } = await import("@/lib/quote-tools");
  const qs = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "quote"), eq(schema.bookInvoices.status, "open"))).orderBy(desc(schema.bookInvoices.id)).limit(500);
  if (!qs.length) return [];
  const ids = qs.map((q) => q.id);
  const converted = new Set((await db.select({ r: schema.bookInvoices.relatedInvoiceId }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "invoice"), inArray(schema.bookInvoices.relatedInvoiceId, ids)))).map((x) => x.r));
  const ev = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "quote_event"), inArray(sql`(${schema.staffEntries.data}->>'quoteId')::int`, ids)));
  const out: { quote: (typeof qs)[number]; expires: string }[] = [];
  for (const q of qs) {
    if (converted.has(q.id) || q.relatedInvoiceId) continue;
    const mine = ev.filter((e) => Number(e.data.quoteId) === q.id);
    if (mine.some((e) => ["accepted", "declined", "expired"].includes(String(e.data.event)))) continue;
    const sends = [...(q.sentAt ? [q.sentAt] : []), ...mine.filter((e) => e.data.event === "sent").map((e) => e.createdAt)];
    const exp = expiryOf(q.issueDate, sends, st) ?? (dueDateRule ? q.dueDate : null);
    if (!exp || exp < today) continue;
    out.push({ quote: q, expires: exp });
  }
  return out.sort((a, b) => a.expires.localeCompare(b.expires) || a.quote.id - b.quote.id);
}

/* ---------------------------------------------------------------- A427 */

const holdRows = (where: SQL) =>
  db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "doc_quote_inquiry"), eq(schema.staffEntries.status, "open"), where)).orderBy(asc(schema.staffEntries.id));

/** The inquiries this quote holds. */
export async function inquiriesHeldBy(quoteId: number) {
  const rows = await holdRows(sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`);
  const ids = rows.map((r) => Number(r.data.inquiryId));
  return ids.length ? db.select({ id: schema.websiteInquiries.id, name: schema.websiteInquiries.name, status: schema.websiteInquiries.status }).from(schema.websiteInquiries).where(inArray(schema.websiteInquiries.id, ids)) : [];
}
/** inquiry id -> the quotes holding it (for the Website Inquiries page). */
export async function quotesHoldingInquiries(inquiryIds: number[]): Promise<Map<number, { id: number; number: string | null }[]>> {
  const out = new Map<number, { id: number; number: string | null }[]>();
  if (!inquiryIds.length) return out;
  const rows = await holdRows(inArray(sql`(${schema.staffEntries.data}->>'inquiryId')::int`, inquiryIds));
  const qids = [...new Set(rows.map((r) => Number(r.data.quoteId)))];
  const qs = qids.length ? await db.select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number }).from(schema.bookInvoices).where(inArray(schema.bookInvoices.id, qids)) : [];
  for (const r of rows) {
    const q = qs.find((x) => x.id === Number(r.data.quoteId));
    if (!q) continue;
    const k = Number(r.data.inquiryId);
    out.set(k, [...(out.get(k) ?? []), q]);
  }
  return out;
}

/** Link (hold = true) or unlink an inquiry. record: staff_entries "doc_quote_inquiry" and auditLog "quote.holds_inquiry". */
export async function setQuoteHoldsInquiry(quoteId: number, inquiryId: number, hold: boolean, who: Who): Promise<boolean> {
  office(who);
  const [q] = await db.select({ id: schema.bookInvoices.id }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.id, quoteId), eq(schema.bookInvoices.kind, "quote"))).limit(1);
  if (!q) throw new QuoteExtraError("Quote not found.");
  const [i] = await db.select({ id: schema.websiteInquiries.id }).from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, inquiryId)).limit(1);
  if (!i) throw new QuoteExtraError("Inquiry not found. Type the inquiry number from Website Inquiries.");
  const [cur] = await holdRows(sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId} AND (${schema.staffEntries.data}->>'inquiryId')::int = ${inquiryId}`);
  if (hold === !!cur) return false;
  if (hold) await db.insert(schema.staffEntries).values({ kind: "doc_quote_inquiry", userId: who.userId, data: { quoteId, inquiryId } });
  else await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, cur!.id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.holds_inquiry", entityType: "book_invoice", entityId: String(quoteId), after: { inquiryId, hold } });
  return true;
}

/* ---------------------------------------------------------------- A430 */

/* The customer words for this part are settings now (Admin deep audit, Dec 4, 2026): a draft and Abraham's approved copy
   per line, edited on Settings, New Plan Words (src/lib/draft-words.ts, group "eventPlan"). Customers see only the approved copy. */
/** The fields the customer may fill (labels from the order's event details). */
export const EVENT_PLAN_FIELDS = ["venue", "eventType", "guests", "surface", "power", "contact", "contactPhone"] as const;

/** Whether the form shows for this quote: switch On, an open quote not past its due date and not turned into an invoice. */
export async function eventPlanOpen(quoteId: number, st: St, today = todayISO()): Promise<boolean> {
  if (!eventPlanFormOn(st)) return false;
  // Admin deep audit (Dec 4, 2026): not before Abraham approves every line of the customer words (Settings, New Plan Words)
  if (!(await import("@/lib/draft-words")).approvedWords("eventPlan", st as Record<string, unknown>)) return false;
  const [q] = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.id, quoteId), eq(schema.bookInvoices.kind, "quote"))).limit(1);
  return !!q && q.status === "open" && !q.relatedInvoiceId && q.dueDate >= today;
}

/** The customer's details from their link: kept for staff (one open row per quote, replaced by a newer send). Never changes
 * an order. record: staff_entries "doc_event_plan" and auditLog "quote.event_plan". */
export async function saveEventPlan(quoteId: number, fd: FormData, st: St, today = todayISO()): Promise<void> {
  if (!(await eventPlanOpen(quoteId, st, today))) throw new QuoteExtraError("closed");
  const { parseEventDetails } = await import("@/lib/event-details");
  const only = new FormData();
  for (const f of EVENT_PLAN_FIELDS) only.set(f, String(fd.get(f) ?? ""));
  let details: Record<string, string>;
  try {
    details = parseEventDetails(only);
  } catch (e) {
    throw new QuoteExtraError(e instanceof Error ? e.message : "Check the details.");
  }
  if (!Object.keys(details).length) throw new QuoteExtraError("Fill in at least one detail.");
  await db.update(schema.staffEntries).set({ status: "replaced" }).where(and(eq(schema.staffEntries.kind, "doc_event_plan"), eq(schema.staffEntries.status, "open"), sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`));
  await db.insert(schema.staffEntries).values({ kind: "doc_event_plan", userId: null, data: { quoteId, details } });
  await db.insert(schema.auditLog).values({ userId: null, action: "quote.event_plan", entityType: "book_invoice", entityId: String(quoteId), after: details });
}

/** The latest details the customer sent for this quote, and whether staff reviewed them. */
export async function eventPlanOf(quoteId: number) {
  const [r] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "doc_event_plan"), eq(schema.staffEntries.status, "open"), sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`)).orderBy(desc(schema.staffEntries.id)).limit(1);
  return r ? { id: r.id, details: (r.data.details ?? {}) as Record<string, string>, at: r.createdAt, reviewedAt: r.decidedAt, reviewedBy: r.decidedBy } : null;
}

/** Staff mark the details reviewed. record: auditLog "quote.event_plan_reviewed". */
export async function markEventPlanReviewed(quoteId: number, who: Who) {
  office(who);
  const p = await eventPlanOf(quoteId);
  if (!p) throw new QuoteExtraError("No event details from the customer yet.");
  await db.update(schema.staffEntries).set({ decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, p.id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.event_plan_reviewed", entityType: "book_invoice", entityId: String(quoteId) });
}
