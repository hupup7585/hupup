import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B46 (Complete Rental p7 §5.3, "Rental status lifecycle") and CR-B53 (p8 §6.1: "mark lost, or reopen an
 * order only with appropriate permission and reason").
 *
 * The document's lifecycle has 15 steps; the system keeps its own statuses (leads in website_inquiries, quotes in
 * pos_quote_versions, orders in orders.status with delivery stages). This module maps every record to the document's
 * step, lists the permitted moves between steps, and adds the two missing actions: Mark Lost (or Declined) and Reopen.
 * Nothing is renamed and no status is added (no migration).
 *
 * Switches, both Off to start (today):
 *  - rentalLifecycleOn: lifecycleOf() answers (Off: null, nothing read).
 *  - orderLostReopenOn: markOrderLost() and reopenOrder() work (Off: refused, nothing changes).
 * Staff only. Never touches money: an order with money paid on it can't be marked lost (cancel and refund stay the
 * Owner's separate steps). Reopen goes through the staff hold (putOnHold), which re-checks every item under the stock
 * locks, so a reopened order never takes a unit someone else booked.
 */
export const LIFECYCLE = [
  "lead",
  "quote_draft",
  "quote_sent",
  "held",
  "confirmed",
  "preparing",
  "out_for_delivery",
  "delivered",
  "pickup_scheduled",
  "returned_inspection",
  "completed",
  "canceled",
  "lost",
  "declined",
  "expired",
] as const;
export type LifecycleStep = (typeof LIFECYCLE)[number];

/** Staff words (Title Case, as in the document's table). */
export const LIFECYCLE_LABEL: Record<LifecycleStep, string> = {
  lead: "Lead or Inquiry",
  quote_draft: "Quote Draft",
  quote_sent: "Quote Sent",
  held: "Tentative or Held",
  confirmed: "Confirmed",
  preparing: "Preparing or Pulling",
  out_for_delivery: "Loaded or Out for Delivery",
  delivered: "Delivered or Active Rental",
  pickup_scheduled: "Pickup Scheduled",
  returned_inspection: "Returned or Inspection",
  completed: "Completed",
  canceled: "Canceled",
  lost: "Lost",
  declined: "Declined",
  expired: "Expired",
};

/** Whether the step holds stock (the document's "no inventory block" / "stock allocated" column). */
export const HOLDS_STOCK: Record<LifecycleStep, boolean> = {
  lead: false,
  quote_draft: false,
  quote_sent: false,
  held: true,
  confirmed: true,
  preparing: true,
  out_for_delivery: true,
  delivered: true,
  pickup_scheduled: true,
  returned_inspection: true,
  completed: false,
  canceled: false,
  lost: false,
  declined: false,
  expired: false,
};

/** The permitted moves, from the document's table (a step back after a mis-click is listed where the system allows it). */
export const LIFECYCLE_MOVES: Record<LifecycleStep, readonly LifecycleStep[]> = {
  lead: ["quote_draft", "held", "confirmed", "lost", "declined"],
  quote_draft: ["quote_sent", "held", "confirmed", "lost", "declined", "expired"],
  quote_sent: ["quote_draft", "held", "confirmed", "lost", "declined", "expired"],
  held: ["confirmed", "canceled", "lost", "declined", "expired"],
  confirmed: ["preparing", "out_for_delivery", "delivered", "canceled"],
  preparing: ["confirmed", "out_for_delivery", "delivered", "canceled"],
  out_for_delivery: ["confirmed", "delivered"],
  delivered: ["confirmed", "pickup_scheduled", "returned_inspection", "completed"],
  pickup_scheduled: ["delivered", "returned_inspection", "completed"],
  returned_inspection: ["delivered", "completed"],
  completed: ["returned_inspection"],
  canceled: ["held"],
  lost: ["held"],
  declined: ["held"],
  expired: ["held"],
};
export const isLifecycleMove = (from: LifecycleStep, to: LifecycleStep) => from === to || LIFECYCLE_MOVES[from].includes(to);

type Settings = Record<string, unknown>;
const on = (s: Settings, k: string) => s[k] === true || s[k] === "true";
async function settings(): Promise<Settings> {
  return (await (await import("@/lib/settings")).getSettings()) as unknown as Settings;
}

/** A website inquiry's step. */
export function leadStep(status: string): LifecycleStep | "order" {
  if (status === "converted") return "order";
  if (status === "not_proceeding") return "lost";
  if (status === "spam") return "declined";
  return "lead";
}

/** A quote's step: expired after its valid-until day, sent once its quote document exists, else a draft. */
export function quoteStep(q: { bookInvoiceId: number | null; validUntil?: string | null }, todayIso: string): LifecycleStep {
  if (q.validUntil && todayIso > q.validUntil) return "expired";
  return q.bookInvoiceId ? "quote_sent" : "quote_draft";
}

/**
 * An order's step, from its status, its stop stages (delivery_events), whether a unit waits for inspection, and its
 * balance. Pure: the caller reads the facts.
 */
export function orderStep(o: { status: string; eventDetails?: unknown; stages?: string[]; awaitingInspection?: boolean; balanceCents?: number }): LifecycleStep {
  const d = o.eventDetails && typeof o.eventDetails === "object" ? (o.eventDetails as Record<string, unknown>) : {};
  const closed = d.closedAs === "lost" || d.closedAs === "declined" ? (d.closedAs as LifecycleStep) : null;
  const stages = new Set(o.stages ?? []);
  switch (o.status) {
    case "HOLD":
    case "PENDING_PAYMENT":
    case "ON_HOLD":
    case "NEEDS_ATTENTION":
      return "held";
    case "CONFIRMED":
      if (stages.has("loaded") || stages.has("out_for_delivery") || stages.has("arrived")) return "out_for_delivery";
      if (stages.has("accepted")) return "preparing";
      return "confirmed";
    case "DELIVERED":
      return stages.has("out_for_pickup") ? "pickup_scheduled" : "delivered";
    case "PICKED_UP":
      return o.awaitingInspection || (o.balanceCents ?? 0) > 0 ? "returned_inspection" : "completed";
    case "CANCELLED":
      return closed ?? "canceled";
    case "HOLD_EXPIRED":
      return closed ?? "expired";
    default:
      return "held";
  }
}

/** One order's step now (rentalLifecycleOn; Off = null, nothing read). */
export async function lifecycleOf(orderId: number): Promise<{ step: LifecycleStep; label: string; holdsStock: boolean } | null> {
  if (!on(await settings(), "rentalLifecycleOn")) return null;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const ev = await db.select({ stage: schema.deliveryEvents.stage }).from(schema.deliveryEvents).where(eq(schema.deliveryEvents.orderId, orderId));
  let waiting = false;
  if (o.status === "PICKED_UP") {
    const units = await db.select({ unitId: schema.unitBookings.unitId }).from(schema.unitBookings).where(eq(schema.unitBookings.orderId, orderId));
    if (units.length) {
      const care = await import("@/lib/unit-care");
      const pending = await care.awaitingInspection();
      const unclean = await care.awaitingCleaning().catch(() => new Map<number, Date>()); // Admin idea #4 (empty while Off)
      waiting = units.some((u) => pending.has(u.unitId) || unclean.has(u.unitId));
    }
  }
  const { balanceDueCents } = await import("@/lib/balance-due");
  const step = orderStep({ status: o.status, eventDetails: o.eventDetails, stages: ev.map((e) => e.stage), awaitingInspection: waiting, balanceCents: balanceDueCents(o) });
  return { step, label: LIFECYCLE_LABEL[step], holdsStock: HOLDS_STOCK[step] };
}

const NOT_BOOKED = ["HOLD", "PENDING_PAYMENT", "ON_HOLD", "HOLD_EXPIRED"] as const;

/**
 * Mark an order Lost (the customer went elsewhere) or Declined (the customer said no), with a reason. Only an order
 * not booked yet and with no money on it. Its hold ends at once (Cancelled, or kept as Hold Expired), so the items are
 * free; everything is kept. Logged with the reason. orderLostReopenOn, Off = refused.
 */
export async function markOrderLost(orderId: number, input: { as?: unknown; reason?: unknown }, userId: number | null): Promise<{ ok: boolean; message: string }> {
  if (!on(await settings(), "orderLostReopenOn")) return { ok: false, message: "Mark Lost is off. The Owner turns it on in Settings." };
  const as = input.as === "declined" ? "declined" : "lost";
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!reason) return { ok: false, message: "Write the reason (for example: booked with another company)." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (!(NOT_BOOKED as readonly string[]).includes(o.status)) return { ok: false, message: "Only an order that is not booked yet (held, awaiting payment, on hold or hold expired) can be marked lost." };
  if (o.paidCents > 0) return { ok: false, message: "Money was paid on this order, so it can't be marked lost. Cancel it instead (a refund is a separate step)." };
  const to = o.status === "HOLD_EXPIRED" ? "HOLD_EXPIRED" : "CANCELLED";
  if (to !== o.status) {
    const refused = await (await import("@/lib/services/orders")).checkStatusChange(orderId, to, { from: o.status, by: userId, via: "admin" });
    if (refused) return { ok: false, message: refused };
  }
  const details = { ...((o.eventDetails ?? {}) as Record<string, string>), closedAs: as, closedReason: reason };
  const [done] = await db
    .update(schema.orders)
    .set({ status: to, eventDetails: details, ...(to === "CANCELLED" ? { holdExpiresAt: null } : {}), updatedAt: new Date() })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, o.status), eq(schema.orders.paidCents, 0)))
    .returning({ id: schema.orders.id });
  if (!done) return { ok: false, message: "The order changed just now. Open it again and try once more." };
  await db.insert(schema.auditLog).values({ userId, action: `order.marked_${as}`, entityType: "order", entityId: String(orderId), before: { status: o.status }, after: { status: to, closedAs: as, reason } });
  return { ok: true, message: as === "declined" ? "Marked declined. The items are free; the order is kept." : "Marked lost. The items are free; the order is kept." };
}

/**
 * Reopen a lost, declined, cancelled or expired order (no money on it) as a staff hold until `end`, with a reason.
 * The staff hold checks every item again under the stock locks; when one is no longer free nothing changes.
 * orderLostReopenOn, Off = refused.
 */
export async function reopenOrder(orderId: number, input: { reason?: unknown; end: Date }, userId: number | null): Promise<{ ok: boolean; message: string }> {
  if (!on(await settings(), "orderLostReopenOn")) return { ok: false, message: "Reopen is off. The Owner turns it on in Settings." };
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!reason) return { ok: false, message: "Write the reason (for example: the customer called back)." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (!["CANCELLED", "HOLD_EXPIRED"].includes(o.status)) return { ok: false, message: "Only a lost, declined, cancelled or expired order can be reopened." };
  if (o.paidCents > 0) return { ok: false, message: "Money was paid on this order, so it is reopened by the Owner from the order page, not here." };
  const r = await (await import("@/lib/services/orders")).putOnHold(orderId, input.end, userId);
  if (!r.ok) return r;
  const prev = (o.eventDetails ?? {}) as Record<string, string>;
  const next = { ...prev };
  delete next.closedAs;
  delete next.closedReason;
  await db.update(schema.orders).set({ eventDetails: next }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId, action: "order.reopened", entityType: "order", entityId: String(orderId), before: { status: o.status, closedAs: prev.closedAs ?? null }, after: { status: "ON_HOLD", reason, holdUntil: input.end.toISOString() } });
  return { ok: true, message: `Reopened. ${r.message}` };
}

/** Lead and quote counts by step (for a dashboard or report): read only, nothing while rentalLifecycleOn is Off. */
export async function leadSteps(): Promise<Record<string, number> | null> {
  if (!on(await settings(), "rentalLifecycleOn")) return null;
  const rows = await db.select({ status: schema.websiteInquiries.status, n: sql<number>`count(*)::int` }).from(schema.websiteInquiries).groupBy(schema.websiteInquiries.status);
  const out: Record<string, number> = {};
  for (const r of rows) {
    const step = leadStep(r.status);
    out[step] = (out[step] ?? 0) + Number(r.n);
  }
  return out;
}

