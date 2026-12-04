import { and, desc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, messages), each behind its own switch (all Off = today):
 * - A508 emailCcOn: the emails staff write in the Admin inbox (new emails and replies) can copy up to five more
 *   addresses. Checked here, sent with that one email, and written down (staff_entries "msg_cc" + auditLog "inbox.cc").
 *   Automatic emails never carry a copy.
 * - A511 orderEmailHistoryOn: a read-only list of the emails about an order (Sent copies naming the order number or
 *   sent to the customer, email notes in the activity log, and what happened to them from email_events).
 * - A526 browserAlertsOn: new website orders and inquiries since a time, for the browser pop-up (staff only).
 * - A515 (choose whether staff can see a worker's synced email) does not apply: there is one shared info@ inbox and
 *   no inbox sync per worker.
 */
type St = Record<string, unknown> | null | undefined;
export const emailCcOn = (st: St) => st?.emailCcOn === true;
export const orderEmailHistoryOn = (st: St) => st?.orderEmailHistoryOn === true;
export const browserAlertsOn = (st: St) => st?.browserAlertsOn === true;

export class MsgExtrasError extends Error {}
export const CC_MAX = 5;
const ADDRESS = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]{2,}$/;

/** A508: the Copy To box, split on commas, semicolons or spaces; each address checked; at most five; no repeats. */
export function parseCc(raw: unknown, to = ""): string[] {
  const parts = String(raw ?? "").split(/[\s,;]+/).map((a) => a.trim().toLowerCase()).filter(Boolean);
  const bad = parts.find((a) => !ADDRESS.test(a));
  if (bad) throw new MsgExtrasError(`This copy address is not right: ${bad.slice(0, 80)}`);
  const list = [...new Set(parts)].filter((a) => a !== to.trim().toLowerCase());
  if (list.length > CC_MAX) throw new MsgExtrasError(`Copy at most ${CC_MAX} addresses.`);
  return list;
}

/** A508: write down who was copied. record: staff_entries "msg_cc" and auditLog "inbox.cc". */
export async function recordCc(replyId: number, cc: string[], userId: number | null) {
  if (!cc.length) return;
  await db.insert(schema.staffEntries).values({ kind: "msg_cc", userId, data: { replyId, cc } } as typeof schema.staffEntries.$inferInsert);
  await db.insert(schema.auditLog).values({ userId, action: "inbox.cc", entityType: "inbox_reply", entityId: String(replyId), after: { cc } });
}

/** A508: the copies of the Sent emails given, by Sent id. */
export async function ccOf(replyIds: number[]): Promise<Map<number, string[]>> {
  if (!replyIds.length) return new Map();
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "msg_cc"), inArray(sql`(${schema.staffEntries.data}->>'replyId')::int`, replyIds)));
  return new Map(rows.map((r) => [Number(r.data.replyId), (r.data.cc as string[]) ?? []]));
}

export type EmailHistoryRow = { at: Date; source: "sent" | "activity" | "delivery"; to: string | null; subject: string; result: string };

/** A511: every email about this order we have a record of, newest first. Reads only. */
export async function orderEmailHistory(orderId: number): Promise<EmailHistoryRow[]> {
  const [o] = await db.select({ id: schema.orders.id, customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return [];
  const [c] = o.customerId ? await db.select({ email: schema.customers.email }).from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const email = c?.email?.trim().toLowerCase() || null;
  const num = orderNumber(orderId);
  const r = schema.inboxReplies;
  // the order number as a whole word in the subject or body ("Order #1438", "order 1438"), or any email to the customer
  const word = sql`(${r.subject} ~ ${`(^|[^0-9])${num}([^0-9]|$)`} or ${r.body} ~ ${`(^|[^0-9])${num}([^0-9]|$)`})`;
  const sent = await db
    .select()
    .from(r)
    .where(email ? or(word, eq(sql`lower(${r.toAddress})`, email)) : word)
    .orderBy(desc(r.createdAt))
    .limit(100);
  const out: EmailHistoryRow[] = sent.map((s) => ({ at: s.createdAt, source: "sent", to: s.toAddress, subject: s.subject, result: s.sent ? "Sent" : `Not sent${s.error ? `: ${s.error.slice(0, 120)}` : ""}` }));
  const log = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), ilike(schema.auditLog.action, "%email%")))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(50);
  for (const l of log) out.push({ at: l.createdAt, source: "activity", to: null, subject: l.action, result: "In the activity log" });
  if (email) {
    const ev = await db.select().from(schema.emailEvents).where(and(eq(schema.emailEvents.email, email), inArray(schema.emailEvents.type, ["email.bounced", "email.complained", "email.delivery_delayed", "email.failed", "email.opened", "email.clicked"]))).orderBy(desc(schema.emailEvents.at)).limit(50);
    for (const e of ev) out.push({ at: e.at, source: "delivery", to: e.email, subject: e.subject ?? "(no subject)", result: e.type.replace(/^email\./, "").replace(/_/g, " ") });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

export type NewAlert = { key: string; title: string; body: string; href: string; at: string };

/** A526: new website orders and website inquiries after `since` (at most a day back), oldest first, at most 20. */
export async function newSince(since: Date, now = new Date()): Promise<NewAlert[]> {
  const from = new Date(Math.max(since.getTime(), now.getTime() - 86_400_000));
  const orders = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, at: schema.orders.createdAt })
    .from(schema.orders)
    .where(and(eq(schema.orders.channel, "WEB"), inArray(schema.orders.status, ["PENDING_PAYMENT", "CONFIRMED", "NEEDS_ATTENTION"]), gt(schema.orders.createdAt, from)))
    .limit(20);
  const inq = await db
    .select({ id: schema.websiteInquiries.id, name: schema.websiteInquiries.name, at: schema.websiteInquiries.createdAt })
    .from(schema.websiteInquiries)
    .where(and(gt(schema.websiteInquiries.createdAt, from), sql`${schema.websiteInquiries.status} <> 'spam'`))
    .limit(20);
  return [
    ...orders.map((o) => ({ key: `o${o.id}`, title: "New Website Order", body: `Order number ${orderNumber(o.id)}${o.eventDate ? ` for ${o.eventDate}` : ""}`, href: `/admin/orders/${o.id}`, at: o.at.toISOString() })),
    ...inq.map((i) => ({ key: `i${i.id}`, title: "New Website Inquiry", body: `From ${i.name.slice(0, 60)}`, href: `/admin/inquiries#inquiry-${i.id}`, at: i.at.toISOString() })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, 20);
}
