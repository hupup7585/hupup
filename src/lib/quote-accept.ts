import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan A413 / A415 / A426 (Dec 3, 2026), register "Conflict" rows: the plan's Part 0 keeps online quote acceptance
 * out of Phase 1, so today's behaviour stays the default and the document's version is behind quoteAcceptOnlineOn (Off).
 * - A415: the customer's own signed link (/invoice/[id]) already shows the quote as it is now, so changes show live.
 * - A413: with the switch On, that page shows an Accept box: the customer types their name and the acceptance is recorded
 *   on the quote's timeline (Quote Tools). Paying stays on the existing pay steps; nothing is charged here.
 * - A426: staff can turn online accepting off for one quote; the box is then never shown for it.
 * The customer words are Abraham's approved copy (Settings, New Plan Words); nothing shows before every line is approved. Nothing is sent, charged or deleted.
 */
type St = Record<string, unknown> | null | undefined;
export const quoteAcceptOnlineOn = (st: St) => st?.quoteAcceptOnlineOn === true;
export class QuoteAcceptError extends Error {}

/* The customer words for this part are settings now (Admin deep audit, Dec 4, 2026): a draft and Abraham's approved copy
   per line, edited on Settings, New Plan Words (src/lib/draft-words.ts, group "quoteAccept"). Customers see only the approved copy. */

const nameOk = (v: unknown) => {
  const t = String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120);
  return t.length >= 2 && !/[<>]/.test(t) ? t : null;
};

export async function noOnlineAccept(quoteId: number): Promise<boolean> {
  const [r] = await db.select({ id: schema.staffEntries.id }).from(schema.staffEntries)
    .where(and(eq(schema.staffEntries.kind, "quote_no_online"), eq(schema.staffEntries.status, "open"), sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`)).limit(1);
  return !!r;
}

/** A426. record: staff_entries "quote_no_online" and auditLog "quote.online_accept". */
export async function setNoOnlineAccept(quoteId: number, off: boolean, who: { userId: number | null; role: string }) {
  if (who.role === "delivery") throw new QuoteAcceptError("Not allowed.");
  const [q] = await db.select({ id: schema.bookInvoices.id }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.id, quoteId), eq(schema.bookInvoices.kind, "quote"))).limit(1);
  if (!q) throw new QuoteAcceptError("Quote not found.");
  const now = await noOnlineAccept(quoteId);
  if (off && !now) await db.insert(schema.staffEntries).values({ kind: "quote_no_online", userId: who.userId, data: { quoteId } });
  if (!off && now) await db.update(schema.staffEntries).set({ status: "removed" }).where(and(eq(schema.staffEntries.kind, "quote_no_online"), sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "quote.online_accept", entityType: "book_invoice", entityId: String(quoteId), after: { allowed: !off } });
}

async function accepted(quoteId: number): Promise<boolean> {
  const [r] = await db.select({ id: schema.staffEntries.id }).from(schema.staffEntries)
    .where(and(eq(schema.staffEntries.kind, "quote_event"), sql`(${schema.staffEntries.data}->>'quoteId')::int = ${quoteId}`, sql`${schema.staffEntries.data}->>'event' = 'accepted'`)).limit(1);
  return !!r;
}

/** Whether the Accept box shows: switch On, an open quote, not turned off for it, not accepted yet, not past its due date. */
export async function canAcceptOnline(quoteId: number, st: St, today = todayISO()): Promise<"yes" | "accepted" | "no"> {
  if (!quoteAcceptOnlineOn(st)) return "no";
  // Admin deep audit (Dec 4, 2026): not before Abraham approves every line of the customer words (Settings, New Plan Words)
  if (!(await import("@/lib/draft-words")).approvedWords("quoteAccept", st as Record<string, unknown>)) return "no";
  const [q] = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.id, quoteId), eq(schema.bookInvoices.kind, "quote"))).limit(1);
  if (!q || q.status !== "open" || q.dueDate < today) return "no";
  if (await noOnlineAccept(quoteId)) return "no";
  return (await accepted(quoteId)) ? "accepted" : "yes";
}

/** A413: the customer accepts from their own link. record: staff_entries "quote_event" (accepted) and auditLog "quote.accepted_online". */
export async function acceptOnline(quoteId: number, name: unknown, st: St, today = todayISO()) {
  const can = await canAcceptOnline(quoteId, st, today);
  if (can === "accepted") return;
  if (can !== "yes") throw new QuoteAcceptError("This quote cannot be accepted online.");
  const n = nameOk(name);
  if (!n) throw new QuoteAcceptError("Type your full name.");
  await db.insert(schema.staffEntries).values({ kind: "quote_event", userId: null, data: { quoteId, event: "accepted", note: `Accepted online by ${n}` } });
  await db.insert(schema.auditLog).values({ userId: null, action: "quote.accepted_online", entityType: "book_invoice", entityId: String(quoteId), after: { name: n } });
}
