import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, quotes), on the Books quotes (Q-1001...). Switch
 * quoteToolsOn (Off = no Quote Tools page and no link, exactly as today). Staff record what happened; nothing here sends
 * anything to a customer or a planner, charges, or deletes. Words for customers stay drafts.
 * - CR-B57 / A423: a timeline per quote: sent, viewed, signed, accepted, declined, expired, converted, reminder sent
 *   (sent and converted are read from the quote itself; the rest are recorded by staff)
 * - A421: the expiry date counted from the first or the latest send (quoteExpiryDays, quoteExpiryFrom)
 * - A422: the list of quotes whose reminder is due (quoteReminderDays before expiry); staff send it themselves and
 *   mark it sent. Automatic reminder emails are not built (customer-facing words: a question for Abraham).
 * - A424: a draft expiry line for the quote email (quoteExpiryLineDraft), shown only; never added to an email here
 * - A429 / CR-B56: several quotes for one customer grouped as Option A, B, C, with the one the customer chose
 * - A302: lines marked optional (the customer may take them), with the total with and without them
 * - A414: move quote lines up or down while the quote is a draft
 * - A428: a planner (name, email or phone) and the planner's review recorded by staff
 */
type St = Record<string, unknown> | null | undefined;
export const quoteToolsOn = (st: St) => st?.quoteToolsOn === true;
export class QuoteToolError extends Error {}
type Who = { userId: number | null; role: string };

export const QUOTE_EVENTS = [
  ["sent", "Sent"],
  ["viewed", "Viewed"],
  ["signed", "Signed"],
  ["accepted", "Accepted"],
  ["declined", "Declined"],
  ["expired", "Expired"],
  ["converted", "Turned Into an Invoice"],
  ["reminder", "Reminder Sent"],
  ["planner_sent", "Given to the Planner"],
  ["planner_ok", "Planner Approved"],
  ["planner_changes", "Planner Asked for Changes"],
] as const;
export type QuoteEvent = (typeof QUOTE_EVENTS)[number][0];
const plain = (v: unknown, max: number) => {
  const t = String(v ?? "").trim().slice(0, max);
  if (/[<>]/.test(t)) throw new QuoteToolError("Plain words only (no < or >).");
  return t;
};

export async function quoteById(id: number) {
  const [q] = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.id, id), eq(schema.bookInvoices.kind, "quote"))).limit(1);
  return q ?? null;
}
const mustQuote = async (id: number) => {
  const q = await quoteById(id);
  if (!q) throw new QuoteToolError("Quote not found.");
  return q;
};
const entries = (kind: string, quoteIds: number[]) =>
  quoteIds.length
    ? db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, kind), inArray(sql`(${schema.staffEntries.data}->>'quoteId')::int`, quoteIds))).orderBy(asc(schema.staffEntries.createdAt))
    : Promise.resolve([] as (typeof schema.staffEntries.$inferSelect)[]);

/** record: staff_entries "quote_event" and auditLog "quote.event". */
export async function recordEvent(quoteId: number, event: string, note: string, who: Who): Promise<void> {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  if (!QUOTE_EVENTS.some(([k]) => k === event) || event === "converted") throw new QuoteToolError("Choose what happened.");
  await mustQuote(quoteId);
  await db.insert(schema.staffEntries).values({ kind: "quote_event", userId: who.userId, data: { quoteId, event, note: plain(note, 300) } });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.event", entityType: "book_invoice", entityId: String(quoteId), after: { event } });
}

export type TimelineRow = { event: QuoteEvent; at: Date; note: string; userId: number | null; auto: boolean };
/** CR-B57: what happened to the quote, oldest first. */
export async function timeline(quoteId: number): Promise<TimelineRow[]> {
  const q = await mustQuote(quoteId);
  const rows: TimelineRow[] = (await entries("quote_event", [quoteId])).map((e) => ({ event: e.data.event as QuoteEvent, at: e.createdAt, note: String(e.data.note ?? ""), userId: e.userId, auto: false }));
  if (q.sentAt) rows.push({ event: "sent", at: q.sentAt, note: "Issued in Books", userId: q.createdBy, auto: true });
  const [inv] = await db.select({ id: schema.bookInvoices.id, number: schema.bookInvoices.number, createdAt: schema.bookInvoices.createdAt }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.relatedInvoiceId, quoteId), eq(schema.bookInvoices.kind, "invoice"))).limit(1);
  if (inv) rows.push({ event: "converted", at: inv.createdAt, note: inv.number ?? `Invoice ${inv.id}`, userId: null, auto: true });
  return rows.sort((a, b) => +a.at - +b.at);
}
export const eventLabel = (e: string) => QUOTE_EVENTS.find(([k]) => k === e)?.[1] ?? e;

/** A421: the expiry date: issue date when never sent, else the first or the latest send, plus the days. Null = no expiry. */
export function expiryOf(issueDate: string, sends: Date[], st: St): string | null {
  const days = Number(st?.quoteExpiryDays ?? 0);
  if (!Number.isInteger(days) || days <= 0) return null;
  const sorted = sends.map((d) => todayISO(d)).sort();
  const base = sorted.length ? (st?.quoteExpiryFrom === "latest" ? sorted[sorted.length - 1] : sorted[0]) : issueDate;
  return addDays(base, days);
}
const sendsOf = (rows: TimelineRow[]) => rows.filter((r) => r.event === "sent").map((r) => r.at);

/** A422: open quotes, not turned into an invoice, whose reminder day has come and with no reminder recorded since. */
export async function remindersDue(st: St, today = todayISO()) {
  const before = Number(st?.quoteReminderDays ?? 0);
  if (!(Number(st?.quoteExpiryDays ?? 0) > 0) || !Number.isInteger(before) || before < 0) return [];
  const qs = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "quote"), eq(schema.bookInvoices.status, "open"))).orderBy(desc(schema.bookInvoices.id)).limit(300);
  const converted = new Set((qs.length ? await db.select({ r: schema.bookInvoices.relatedInvoiceId }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "invoice"), inArray(schema.bookInvoices.relatedInvoiceId, qs.map((q) => q.id)))) : []).map((x) => x.r));
  const ev = await entries("quote_event", qs.map((q) => q.id));
  const out: { quote: (typeof qs)[number]; expires: string }[] = [];
  for (const q of qs) {
    if (converted.has(q.id)) continue;
    const mine = ev.filter((e) => e.data.quoteId === q.id);
    if (mine.some((e) => ["accepted", "declined", "expired"].includes(String(e.data.event)))) continue;
    const sends = [...(q.sentAt ? [q.sentAt] : []), ...mine.filter((e) => e.data.event === "sent").map((e) => e.createdAt)];
    const exp = expiryOf(q.issueDate, sends, st);
    if (!exp || today < addDays(exp, -before) || today > exp) continue;
    const lastSend = sends.map((d) => +d).sort().pop() ?? 0;
    if (mine.some((e) => e.data.event === "reminder" && +e.createdAt >= lastSend && todayISO(e.createdAt) >= addDays(exp, -before))) continue;
    out.push({ quote: q, expires: exp });
  }
  return out;
}

/** A424: the draft line for the quote email with the date filled in (shown to staff only). */
export const expiryLineDraft = (st: St, date: string) => {
  const w = String(st?.quoteExpiryLineDraft ?? "").trim();
  return w ? w.replaceAll("[date]", date) : null;
};

/** A429 / CR-B56: group quotes as options for one customer. record: staff_entries "quote_group". */
export async function groupOptions(quoteIds: number[], label: string, who: Who): Promise<number> {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  const ids = [...new Set(quoteIds)].filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length < 2 || ids.length > 5) throw new QuoteToolError("Choose 2 to 5 quotes.");
  const qs = await db.select().from(schema.bookInvoices).where(and(inArray(schema.bookInvoices.id, ids), eq(schema.bookInvoices.kind, "quote")));
  if (qs.length !== ids.length) throw new QuoteToolError("Every number must be a quote.");
  const [r] = await db.insert(schema.staffEntries).values({ kind: "quote_group", userId: who.userId, data: { quoteIds: ids, label: plain(label, 80), chosen: null } }).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.options", entityType: "book_invoice", entityId: String(ids[0]), after: { group: r.id, ids } });
  return r.id;
}
export async function groupsFor(quoteId: number) {
  const all = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "quote_group"), eq(schema.staffEntries.status, "open")));
  return all.filter((g) => (g.data.quoteIds as number[]).includes(quoteId));
}
/** The customer chose one option (recorded by staff). */
export async function chooseOption(groupId: number, quoteId: number, who: Who) {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  const [g] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.id, groupId), eq(schema.staffEntries.kind, "quote_group"))).limit(1);
  if (!g || !(g.data.quoteIds as number[]).includes(quoteId)) throw new QuoteToolError("That quote is not one of these options.");
  await db.update(schema.staffEntries).set({ data: { ...g.data, chosen: quoteId }, decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, groupId));
  await recordEvent(quoteId, "accepted", "Chosen from the options", who);
}
export const optionLetter = (i: number) => String.fromCharCode(65 + i);

/** A302: optional lines. record: staff_entries "quote_optional" (one row per quote, the line ids). */
export async function setOptional(quoteId: number, lineIds: number[], who: Who) {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  await mustQuote(quoteId);
  const lines = await db.select({ id: schema.bookInvoiceLines.id }).from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, quoteId));
  const ok = new Set(lines.map((l) => l.id));
  const ids = [...new Set(lineIds)].filter((i) => ok.has(i));
  const [cur] = await entries("quote_optional", [quoteId]);
  if (cur) await db.update(schema.staffEntries).set({ data: { quoteId, lineIds: ids } }).where(eq(schema.staffEntries.id, cur.id));
  else await db.insert(schema.staffEntries).values({ kind: "quote_optional", userId: who.userId, data: { quoteId, lineIds: ids } });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.optional", entityType: "book_invoice", entityId: String(quoteId), after: { lineIds: ids } });
}
export async function optionalOf(quoteId: number): Promise<number[]> {
  const [cur] = await entries("quote_optional", [quoteId]);
  return ((cur?.data.lineIds as number[]) ?? []).map(Number);
}
export function totalsWithOptional(lines: { id: number; lineCents: number }[], optional: number[]) {
  const all = lines.reduce((a, l) => a + l.lineCents, 0);
  const opt = lines.filter((l) => optional.includes(l.id)).reduce((a, l) => a + l.lineCents, 0);
  return { withOptional: all, withoutOptional: all - opt, optionalCents: opt };
}

/** A414: move a line up or down (draft quotes only). record: auditLog "quote.line_order". */
export async function moveLine(quoteId: number, lineId: number, dir: "up" | "down", who: Who) {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  const q = await mustQuote(quoteId);
  if (q.status !== "draft") throw new QuoteToolError("Lines can be moved only while the quote is a draft.");
  const lines = await db.select({ id: schema.bookInvoiceLines.id }).from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, quoteId)).orderBy(asc(schema.bookInvoiceLines.sortOrder), asc(schema.bookInvoiceLines.id));
  const i = lines.findIndex((l) => l.id === lineId);
  if (i < 0) throw new QuoteToolError("Line not found.");
  const j = dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= lines.length) return;
  [lines[i], lines[j]] = [lines[j], lines[i]];
  for (let k = 0; k < lines.length; k++) await db.update(schema.bookInvoiceLines).set({ sortOrder: k }).where(eq(schema.bookInvoiceLines.id, lines[k].id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.line_order", entityType: "book_invoice", entityId: String(quoteId), after: { order: lines.map((l) => l.id) } });
}

/** A428: the planner on this quote. record: staff_entries "quote_planner". */
export async function setPlanner(quoteId: number, name: string, contact: string, who: Who) {
  if (who.role === "delivery") throw new QuoteToolError("Not allowed.");
  await mustQuote(quoteId);
  const n = plain(name, 80);
  if (!n) throw new QuoteToolError("Type the planner's name.");
  const c = plain(contact, 120);
  const [cur] = await entries("quote_planner", [quoteId]);
  if (cur) await db.update(schema.staffEntries).set({ data: { quoteId, name: n, contact: c } }).where(eq(schema.staffEntries.id, cur.id));
  else await db.insert(schema.staffEntries).values({ kind: "quote_planner", userId: who.userId, data: { quoteId, name: n, contact: c } });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.planner", entityType: "book_invoice", entityId: String(quoteId), after: { name: n } });
}
export async function plannerOf(quoteId: number): Promise<{ name: string; contact: string } | null> {
  const [cur] = await entries("quote_planner", [quoteId]);
  return cur ? { name: String(cur.data.name ?? ""), contact: String(cur.data.contact ?? "") } : null;
}
