import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * O29 (Phase 1): a log of privacy requests (a customer asks for a copy of their details, a correction, removal, or no
 * more messages): who asked, how to reach them, when it came in, the date it is due, and when it was done and by whom.
 * Only while privacyRequestLogOn is on (off by default); Owner only. Kept in the audit log, which is never edited, so
 * nothing new is stored elsewhere and nothing is ever deleted by this log: the work itself is done by hand.
 * Open questions for Abraham: the number of days to answer (privacyRequestDueDays, 45 for now), and how removal should
 * work with orders and the books that must be kept (with O28 retention).
 */
export const REQUEST = "privacy.request";
export const DONE = "privacy.request_done";
export const KINDS = { copy: "A Copy of Their Details", correct: "Correct Their Details", remove: "Remove Their Details", stop: "No More Messages" } as const;
export type Kind = keyof typeof KINDS;
export type PrivacyRequest = { id: string; name: string; contact: string; kind: Kind; note: string; receivedOn: string; dueOn: string; overdue: boolean; doneAt: Date | null; doneNote: string; loggedBy: number | null };

const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => day(new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86_400_000));

export function checkRequest(x: { name: string; contact: string; kind: string; receivedOn: string }): string | null {
  if (!x.name.trim()) return "Add the person's name.";
  if (!x.contact.trim()) return "Add a phone number or email to reach them.";
  if (!(x.kind in KINDS)) return "Choose what they asked for.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.receivedOn) || Number.isNaN(Date.parse(x.receivedOn))) return "Choose the date the request came in.";
  return null;
}

export async function addPrivacyRequest(x: { name: string; contact: string; kind: string; note?: string; receivedOn: string }, userId: number | null): Promise<string> {
  const bad = checkRequest(x);
  if (bad) throw new Error(bad);
  // audit Dec 3, 2026: a random part too, so two requests logged in the same moment never share a number
  const id = `PR-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 36 ** 3).toString(36).toUpperCase().padStart(3, "0")}`;
  await db.insert(schema.auditLog).values({ userId, action: REQUEST, entityType: "privacy_request", entityId: id, after: { name: x.name.trim().slice(0, 120), contact: x.contact.trim().slice(0, 160), kind: x.kind, note: (x.note ?? "").trim().slice(0, 500), receivedOn: x.receivedOn } });
  return id;
}

export async function markPrivacyRequestDone(id: string, note: string, userId: number | null): Promise<void> {
  // audit Dec 3, 2026: only a request that was logged, and only once
  const rows = await db.select({ action: schema.auditLog.action }).from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "privacy_request"), eq(schema.auditLog.entityId, id.slice(0, 40))));
  if (!rows.some((r) => r.action === REQUEST)) throw new Error("That request is not in the log.");
  if (rows.some((r) => r.action === DONE)) throw new Error("That request is already marked done.");
  await db.insert(schema.auditLog).values({ userId, action: DONE, entityType: "privacy_request", entityId: id.slice(0, 40), after: { note: note.trim().slice(0, 500) } });
}

export async function listPrivacyRequests(dueDays: number, now = new Date()): Promise<PrivacyRequest[]> {
  const rows = await db.select().from(schema.auditLog).where(inArray(schema.auditLog.action, [REQUEST, DONE])).orderBy(desc(schema.auditLog.id)).limit(2000);
  const done = new Map<string, { at: Date; note: string }>();
  for (const r of rows) if (r.action === DONE && r.entityId && !done.has(r.entityId)) done.set(r.entityId, { at: r.createdAt, note: String((r.after as { note?: string })?.note ?? "") });
  return rows
    .filter((r) => r.action === REQUEST && r.entityId)
    .map((r) => {
      const a = r.after as { name: string; contact: string; kind: Kind; note: string; receivedOn: string };
      const d = done.get(r.entityId!);
      const dueOn = addDays(a.receivedOn, dueDays);
      return { id: r.entityId!, name: a.name, contact: a.contact, kind: a.kind, note: a.note, receivedOn: a.receivedOn, dueOn, overdue: !d && dueOn < day(now), doneAt: d?.at ?? null, doneNote: d?.note ?? "", loggedBy: r.userId };
    });
}
