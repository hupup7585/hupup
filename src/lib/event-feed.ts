import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/*
 * Main proof CR-B138 (Complete Rental p16 §18: webhooks for "order created/updated/canceled, payment status changed,
 * inventory maintenance, customer lead created, delivery completed, and consent changed") and ED-26 (Driver App p5:
 * notifications for new and changed jobs). Outbound webhooks and push are a later phase (Complete Rental p17 §22 phase
 * 7, external integrations; costs and wording need Abraham). The backend piece they both need is built here: one event
 * list a staff app (or, later, a webhook sender) reads in order, made from the records the system already keeps:
 *  - order.created, order.status_changed, order.canceled, payment.status_changed  <- order_status_history
 *  - delivery.stage, delivery.completed                                            <- delivery_events
 *  - inventory.maintenance                                                         <- unit_status_history
 *  - lead.created                                                                  <- website_inquiries
 *  - consent.changed                                                               <- sms_consents
 * Read only: nothing is sent anywhere and nothing is saved. No money amounts, no message text, no phone numbers.
 * Owner switch eventFeedOn, Off to start: eventFeed answers null and the staff route answers 404 (today).
 */
export type FeedEvent = { id: string; at: string; kind: string; entity: string; entityId: string; data: Record<string, string | null> };

const PAYMENT_STATUSES = new Set(["PENDING_PAYMENT", "CONFIRMED", "NEEDS_ATTENTION"]);

export async function eventFeedOn(): Promise<boolean> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return s.eventFeedOn === true || s.eventFeedOn === "true";
}

/** What one status change means for a listener. */
export function statusKind(from: string | null, to: string): string {
  if (!from) return "order.created";
  if (to === "CANCELLED") return "order.canceled";
  if (PAYMENT_STATUSES.has(to) && (from === "HOLD" || from === "PENDING_PAYMENT" || from === "ON_HOLD" || from === "NEEDS_ATTENTION")) return "payment.status_changed";
  return "order.status_changed";
}

/** Events after `since` (oldest first), at most `limit` (1 to 200). */
export async function eventFeed(input: { since: Date; limit?: number }): Promise<FeedEvent[] | null> {
  if (!(await eventFeedOn())) return null;
  const limit = Math.min(200, Math.max(1, Math.round(input.limit ?? 100)));
  const since = input.since.toISOString();
  const r = await db.execute(sql`
    SELECT * FROM (
      SELECT 'osh-' || id AS id, at, 'order' AS entity, order_id::text AS entity_id, from_status AS a, to_status AS b, NULL::text AS c, 'status' AS src FROM order_status_history WHERE at > ${since}::timestamptz
      UNION ALL
      SELECT 'de-' || id, at, 'order', order_id::text, stop, stage, NULL, 'stage' FROM delivery_events WHERE at > ${since}::timestamptz
      UNION ALL
      SELECT 'ush-' || id, at, 'unit', unit_id::text, from_status, to_status, NULL, 'unit' FROM unit_status_history WHERE at > ${since}::timestamptz
      UNION ALL
      SELECT 'wi-' || id, created_at, 'lead', id::text, kind, status, NULL, 'lead' FROM website_inquiries WHERE created_at > ${since}::timestamptz
      UNION ALL
      SELECT 'sc-' || id, created_at, 'customer', coalesce(customer_id::text, ''), scope, action, source, 'consent' FROM sms_consents WHERE created_at > ${since}::timestamptz
    ) e ORDER BY at, id LIMIT ${limit}`);
  return (r.rows as { id: string; at: Date | string; entity: string; entity_id: string; a: string | null; b: string | null; c: string | null; src: string }[]).map((x): FeedEvent => {
    const at = new Date(x.at).toISOString();
    if (x.src === "status") return { id: x.id, at, kind: statusKind(x.a, String(x.b)), entity: x.entity, entityId: x.entity_id, data: { from: x.a, to: x.b } };
    if (x.src === "stage") return { id: x.id, at, kind: x.b === "delivered" || x.b === "picked_up" ? "delivery.completed" : "delivery.stage", entity: x.entity, entityId: x.entity_id, data: { stop: x.a, stage: x.b } };
    if (x.src === "unit") return { id: x.id, at, kind: "inventory.maintenance", entity: x.entity, entityId: x.entity_id, data: { from: x.a, to: x.b } };
    if (x.src === "lead") return { id: x.id, at, kind: "lead.created", entity: x.entity, entityId: x.entity_id, data: { form: x.a, status: x.b } };
    return { id: x.id, at, kind: "consent.changed", entity: x.entity, entityId: x.entity_id, data: { scope: x.a, action: x.b, source: x.c } };
  });
}
