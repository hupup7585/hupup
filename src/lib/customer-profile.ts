import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin): customer extras, each behind its own Admin switch (all
 * Off = the customer page exactly as today). Staff only; nothing here reaches a customer.
 * - A468 / CR-4-3 tags (customerTagsOn)            - A469 own fields (customerFieldsOn + customerFieldList)
 * - A474 referred by (customerReferralOn)          - A478 / CR-A-478 block with reason (customerBlockOn)
 * - A475 ID on file, a short note only (customerIdNoteOn; waits for Abraham's decision, never a picture of an ID)
 * - A483 checklist of tick boxes (customerChecklistOn + customerChecklistItems)
 * - A467 last contact and last customer action dates (customerLastContactOn)
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const customerTagsOn = (st: St) => on(st, "customerTagsOn");
export const customerFieldsOn = (st: St) => on(st, "customerFieldsOn");
export const customerReferralOn = (st: St) => on(st, "customerReferralOn");
export const customerBlockOn = (st: St) => on(st, "customerBlockOn");
export const customerIdNoteOn = (st: St) => on(st, "customerIdNoteOn");
export const customerChecklistOn = (st: St) => on(st, "customerChecklistOn");
export const customerLastContactOn = (st: St) => on(st, "customerLastContactOn");
export const anyProfileOn = (st: St) => [customerTagsOn, customerFieldsOn, customerReferralOn, customerBlockOn, customerIdNoteOn, customerChecklistOn].some((f) => f(st));

/** One name per line in a setting (own field names, checklist items). */
export function lines(v: unknown, max = 20): string[] {
  return [...new Set(String(v ?? "").split(/\r?\n/).map((s) => s.trim().slice(0, 60)).filter(Boolean))].slice(0, max);
}
export const fieldNames = (st: St) => lines(st?.customerFieldList);
export const checklistItems = (st: St) => lines(st?.customerChecklistItems);

export function cleanTags(raw: unknown): string[] {
  return [...new Set(String(raw ?? "").split(/[,\n]/).map((t) => t.trim().replace(/\s+/g, " ").slice(0, 30)).filter(Boolean))].slice(0, 15);
}

export type Profile = typeof schema.customerProfiles.$inferSelect;
const EMPTY = (customerId: number): Profile => ({ customerId, tags: [], custom: {}, referredBy: null, blockedAt: null, blockedReason: null, blockedBy: null, idOnFile: null, checklist: {}, updatedAt: new Date(0) });

export async function profileOf(customerId: number): Promise<Profile> {
  const [p] = await db.select().from(schema.customerProfiles).where(eq(schema.customerProfiles.customerId, customerId)).limit(1);
  return p ?? EMPTY(customerId);
}

export class ProfileError extends Error {}

/**
 * Saves the parts whose switch is on; the rest stay as they are. Blocking and unblocking are the Owner's (a reason is
 * required to block). record: auditLog "customer.profile" with before and after.
 */
export async function saveProfile(customerId: number, form: Record<string, string>, st: St, who: { userId: number | null; role: string }): Promise<boolean> {
  const before = await profileOf(customerId);
  const next = { ...before };
  if (customerTagsOn(st) && "tags" in form) next.tags = cleanTags(form.tags);
  if (customerFieldsOn(st)) {
    const custom: Record<string, string> = {};
    for (const f of fieldNames(st)) {
      const v = String(form[`field:${f}`] ?? before.custom[f] ?? "").trim().slice(0, 200);
      if (v) custom[f] = v;
    }
    next.custom = custom;
  }
  if (customerReferralOn(st) && "referredBy" in form) next.referredBy = form.referredBy.trim().slice(0, 120) || null;
  if (customerIdNoteOn(st) && "idOnFile" in form) next.idOnFile = form.idOnFile.trim().slice(0, 120) || null;
  if (customerChecklistOn(st) && "checklist" in form) {
    const ticked = new Set(form.checklist.split("\n").filter(Boolean));
    next.checklist = Object.fromEntries(checklistItems(st).map((i) => [i, ticked.has(i)]).filter(([, v]) => v));
  }
  if (customerBlockOn(st) && "block" in form) {
    if (who.role !== "owner") throw new ProfileError("Only the Owner can block or unblock a customer.");
    if (form.block === "1") {
      const reason = String(form.blockedReason ?? "").trim().slice(0, 300);
      if (!reason) throw new ProfileError("Please give a reason for blocking.");
      next.blockedAt = before.blockedAt ?? new Date();
      next.blockedReason = reason;
      next.blockedBy = who.userId;
    } else {
      next.blockedAt = null;
      next.blockedReason = null;
      next.blockedBy = null;
    }
  }
  const pick = (p: Profile) => ({ tags: p.tags, custom: p.custom, referredBy: p.referredBy, blocked: p.blockedAt ? p.blockedReason : null, idOnFile: p.idOnFile, checklist: p.checklist });
  if (JSON.stringify(pick(before)) === JSON.stringify(pick(next))) return false;
  const row = { customerId, tags: next.tags, custom: next.custom, referredBy: next.referredBy, blockedAt: next.blockedAt, blockedReason: next.blockedReason, blockedBy: next.blockedBy, idOnFile: next.idOnFile, checklist: next.checklist, updatedAt: new Date() };
  await db.insert(schema.customerProfiles).values(row).onConflictDoUpdate({ target: schema.customerProfiles.customerId, set: row });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "customer.profile", entityType: "customer", entityId: String(customerId), before: pick(before), after: pick(next) });
  return true;
}

/** A478: is this customer blocked (only while the switch is on)? The reason, or null. */
export async function blockedReason(customerId: number | null | undefined, st: St): Promise<string | null> {
  if (!customerBlockOn(st) || !customerId) return null;
  const [p] = await db.select({ at: schema.customerProfiles.blockedAt, why: schema.customerProfiles.blockedReason }).from(schema.customerProfiles).where(eq(schema.customerProfiles.customerId, customerId)).limit(1);
  return p?.at ? (p.why ?? "Blocked") : null;
}

/** A468/A483: customers with a tag, or with a checklist item ticked (for the Customers list filter). */
export async function customersMatching(filter: { tag?: string; tick?: string }): Promise<number[]> {
  const conds = [];
  if (filter.tag) conds.push(sql`${schema.customerProfiles.tags} ? ${filter.tag}`);
  if (filter.tick) conds.push(sql`(${schema.customerProfiles.checklist} ->> ${filter.tick})::boolean = true`);
  if (!conds.length) return [];
  return (await db.select({ id: schema.customerProfiles.customerId }).from(schema.customerProfiles).where(and(...conds))).map((r) => r.id);
}

/** A467: the last time we reached the customer (an outgoing message or call) and the last thing they did (an order, a call, a message). */
export async function lastContact(customerId: number): Promise<{ lastContact: Date | null; lastAction: Date | null }> {
  const [c] = await db.select({ phone: schema.customers.phone }).from(schema.customers).where(eq(schema.customers.id, customerId)).limit(1);
  const [o] = await db.select({ at: schema.orders.createdAt }).from(schema.orders).where(eq(schema.orders.customerId, customerId)).orderBy(desc(schema.orders.createdAt)).limit(1);
  let lastAction: Date | null = o?.at ?? null;
  let lastContactAt: Date | null = null;
  if (c?.phone) {
    const m = schema.messages;
    const [inText] = await db.select({ at: m.createdAt }).from(m).where(and(eq(m.contactPhone, c.phone), eq(m.direction, "in"))).orderBy(desc(m.createdAt)).limit(1);
    const [outText] = await db.select({ at: m.createdAt }).from(m).where(and(eq(m.contactPhone, c.phone), eq(m.direction, "out"))).orderBy(desc(m.createdAt)).limit(1);
    const [inCall] = await db.select({ at: schema.callSessions.startedAt }).from(schema.callSessions).where(eq(schema.callSessions.fromNumber, c.phone)).orderBy(desc(schema.callSessions.startedAt)).limit(1);
    for (const d of [inCall?.at, inText?.at]) if (d && (!lastAction || d > lastAction)) lastAction = d;
    lastContactAt = outText?.at ?? null;
  }
  return { lastContact: lastContactAt, lastAction };
}

/** All tags in use, for the filter list. */
export async function allTags(): Promise<string[]> {
  const rows = await db.select({ tags: schema.customerProfiles.tags }).from(schema.customerProfiles);
  return [...new Set(rows.flatMap((r) => r.tags ?? []))].sort((a, b) => a.localeCompare(b));
}

export async function profilesFor(ids: number[]): Promise<Map<number, Profile>> {
  if (!ids.length) return new Map();
  return new Map((await db.select().from(schema.customerProfiles).where(inArray(schema.customerProfiles.customerId, ids))).map((p) => [p.customerId, p]));
}

/**
 * A478 / CR-A-478: New Booking for a blocked customer (found by phone). Staff are refused with the reason; the Owner
 * may still book (the Owner's override). Null = go ahead (always while the switch is Off).
 */
export async function blockedBookingRefusal(phone: string | null, role: string, st: St): Promise<string | null> {
  if (!customerBlockOn(st) || !phone) return null;
  const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  const why = await blockedReason(c?.id, st);
  if (!why || role === "owner") return null;
  return `Not booked. This customer is blocked: ${why}. Only the Owner can book for them.`;
}
