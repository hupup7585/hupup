/**
 * A38 and CR-B90 (register proof pass, Dec 3, 2026): an operational text to a filtered group of orders, such as
 * every delivery this weekend ("high winds: we will call before setting up"). Behind bulkOrderTextsOn (Off) because
 * every text costs money (about $0.0083 to $0.0113 a segment). Owner only.
 * - The Owner types the words each time (like a reply in Messages) and must give a reason and a kind (safety,
 *   weather or operational); the reason, kind, words and counts go in the Activity log (CR-B90: why it was sent).
 * - Order texts only (never promotions): each goes through the normal text checks (order-text consent, STOP,
 *   Shabbos and Yom Tov holds, pauses). One text per phone number even with several orders. Up to 200 at a time.
 */
import { and, eq, gt, gte, inArray, lte, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO } from "@/lib/dates";

export const BULK_KINDS = ["safety", "weather", "operational"] as const;
export type BulkKind = (typeof BULK_KINDS)[number];
export type BulkFilter = { from: string; to: string; stop: "delivery" | "pickup" | "both" };
export const BULK_MAX = 200; // default; the Owner's bulkOrderTextsMax (1 to 1000) wins
export const bulkMaxOf = (v: unknown) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : BULK_MAX;
};
export const BULK_ERRORS = { dates: "Choose a From and To date (up to 31 days).", words: "Write the text (up to 480 characters).", reason: "Write why this text is sent (at least 5 characters).", kind: "Choose safety, weather or operational.", many: "Too many phone numbers for one group text (Settings): choose fewer days.", none: "No orders match." } as const;
type Target = { phone: string; orderId: number; customerId: number | null };

export function checkFilter(f: BulkFilter): keyof typeof BULK_ERRORS | null {
  if (!isValidISO(f.from) || !isValidISO(f.to) || f.to < f.from) return "dates";
  const days = (Date.parse(f.to) - Date.parse(f.from)) / 86400_000;
  return days > 31 ? "dates" : null;
}

/** The phone numbers of the live orders in the filter, one per number (the order's text number, else the customer's). */
export async function bulkTargets(f: BulkFilter): Promise<Target[]> {
  const O = schema.orders;
  const byDelivery = and(gte(O.eventDate, f.from), lte(O.eventDate, f.to));
  const byPickup = and(gte(O.pickupDate, f.from), lte(O.pickupDate, f.to));
  const orders = await db.select({ id: O.id, customerId: O.customerId, textPhone: O.textPhone }).from(O).where(and(inArray(O.status, ["CONFIRMED", "DELIVERED"] as never[]), f.stop === "delivery" ? byDelivery : f.stop === "pickup" ? byPickup : or(byDelivery, byPickup)));
  const ids = [...new Set(orders.map((o) => o.customerId).filter((x): x is number => !!x))];
  const phones = new Map((ids.length ? await db.select({ id: schema.customers.id, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.id, ids)) : []).map((c) => [c.id, c.phone]));
  const seen = new Map<string, Target>();
  for (const o of orders) {
    const phone = o.textPhone ?? (o.customerId ? phones.get(o.customerId) : null) ?? null;
    if (phone && !seen.has(phone)) seen.set(phone, { phone, orderId: o.id, customerId: o.customerId });
  }
  return [...seen.values()];
}

export async function sendBulkOrderText(input: BulkFilter & { body: string; reason: string; kind: string }, by: { userId: number | null }): Promise<{ ok: false; error: keyof typeof BULK_ERRORS } | { ok: true; sent: number; notSent: number; already: number }> {
  const bad = checkFilter(input);
  if (bad) return { ok: false, error: bad };
  const body = input.body.trim();
  if (!body || body.length > 480) return { ok: false, error: "words" };
  if (input.reason.trim().length < 5) return { ok: false, error: "reason" };
  if (!(BULK_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: "kind" };
  const targets = await bulkTargets(input);
  if (!targets.length) return { ok: false, error: "none" };
  const max = bulkMaxOf(((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).bulkOrderTextsMax);
  if (targets.length > max) return { ok: false, error: "many" };
  const { sendSms } = await import("@/lib/notify");
  let sent = 0;
  let already = 0;
  // audit (Dec 4, 2026): the same words already went to a number in the last 12 hours (a run cut short and sent
  // again, or a double click): that number is skipped, so nobody gets the same bulk text twice
  const M = schema.messages;
  const recent = new Set((await db.select({ to: M.toNumber }).from(M).where(and(eq(M.direction, "out"), eq(M.event, "bulk_order_text"), eq(M.body, body), gt(M.createdAt, new Date(Date.now() - 12 * 3600_000))))).map((r) => r.to));
  for (const t of targets) {
    if (recent.has(t.phone)) {
      already++;
      continue;
    }
    if ((await sendSms(t.phone, body, { kind: "transactional", event: "bulk_order_text", orderId: t.orderId, customerId: t.customerId, userId: by.userId }).catch(() => ({ sent: false }))).sent) sent++;
  }
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "bulk.order_text", entityType: "message", entityId: null, after: { kind: input.kind, reason: input.reason.trim(), words: body, from: input.from, to: input.to, stop: input.stop, numbers: targets.length, sent, already } });
  return { ok: true, sent, notSent: targets.length - sent - already, already };
}
