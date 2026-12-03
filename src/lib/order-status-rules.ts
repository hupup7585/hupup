import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/db/schema";

/**
 * New plan WF-17 (Website-First p6 §5; plan item 14): which status changes an order may make. Owner switch
 * orderStatusRulesOn (default Off = today: any change is accepted). On: a change not in ALLOWED is refused with a plain
 * message ("An order cannot go from Held to Picked Up. ...") and the refusal is logged (audit_log "order.status_refused").
 *
 * ALLOWED is every change the code makes today, so turning the switch on never stops a working flow:
 * - booking and payment: markPaid (waiting -> Confirmed, Awaiting Payment for a partial staff charge, Needs Staff
 *   Attention), the late payment claim (an ended hold, Cancelled or Hold Expired -> Awaiting Payment -> Confirmed)
 * - the clock: releaseExpired, cancelHold, the hang-up check, the same-day cut-off (Held / Awaiting Payment -> Cancelled)
 * - the phone: back to the cart (Awaiting Payment or an ended cart -> Held), a phone hold (Awaiting Payment -> On Hold ->
 *   Awaiting Payment), Shabbos cut-off with an unconfirmed card (-> Needs Staff Attention)
 * - staff hold: Put on Hold (Held, Awaiting Payment, Cancelled, Hold Expired -> On Hold), its payment link (-> Awaiting
 *   Payment), its end (On Hold or its link -> Hold Expired)
 * - Admin: Send Payment Link for a balance (Confirmed -> Awaiting Payment), confirm a Needs Staff Attention order, the
 *   status buttons (Confirmed, Delivered, Picked Up, Cancel), Deliveries (Confirmed or partly paid -> Delivered ->
 *   Picked Up), paid after the Shabbos cut-off (any paid order -> Needs Staff Attention -> Confirmed or Cancelled), card
 *   statuses and Sola notices (-> Needs Staff Attention), the data fix (Needs Staff Attention -> Awaiting Payment)
 * - one step back after a mis-click: Delivered -> Confirmed, Picked Up -> Delivered
 * Refused: jumps that skip a step (Held -> Picked Up, Cancelled -> Delivered), and changes nothing makes today.
 */
export const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  HOLD: ["PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "NEEDS_ATTENTION", "ON_HOLD"],
  PENDING_PAYMENT: ["HOLD", "CONFIRMED", "DELIVERED", "CANCELLED", "NEEDS_ATTENTION", "ON_HOLD", "HOLD_EXPIRED"],
  CONFIRMED: ["PENDING_PAYMENT", "DELIVERED", "CANCELLED", "NEEDS_ATTENTION"],
  DELIVERED: ["CONFIRMED", "PICKED_UP", "NEEDS_ATTENTION"],
  PICKED_UP: ["DELIVERED", "NEEDS_ATTENTION"],
  // audit D (Dec 3, 2026): a cancelled order brought straight back to Delivered is a supported flow today (M57)
  CANCELLED: ["HOLD", "PENDING_PAYMENT", "CONFIRMED", "DELIVERED", "NEEDS_ATTENTION", "ON_HOLD"],
  NEEDS_ATTENTION: ["PENDING_PAYMENT", "CONFIRMED", "DELIVERED", "CANCELLED"],
  ON_HOLD: ["PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "NEEDS_ATTENTION", "HOLD_EXPIRED"],
  HOLD_EXPIRED: ["ON_HOLD", "PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "NEEDS_ATTENTION"],
};

/** Staff words for each status in the refusal message. */
export const STATUS_WORDS: Record<OrderStatus, string> = {
  HOLD: "Held",
  PENDING_PAYMENT: "Awaiting Payment",
  CONFIRMED: "Confirmed",
  DELIVERED: "Delivered",
  PICKED_UP: "Picked Up",
  CANCELLED: "Cancelled",
  NEEDS_ATTENTION: "Needs Staff Attention",
  ON_HOLD: "On Hold",
  HOLD_EXPIRED: "Hold Expired",
};

const NOT_DELIVERED = "It was never delivered; mark it delivered first.";
const ONLY_ON_HOLD = "Only an order on hold can have its hold run out.";
const OUT = "It is out with the customer; it can only go back to Confirmed or on to Picked Up.";
const FINISHED = "The rental is finished; it can only go back to Delivered.";

/** One plain reason for every change that is refused (every pair not in ALLOWED). */
export const REFUSED_REASON: Record<string, string> = {
  "HOLD>DELIVERED": "It is still being booked; confirm it first.",
  "HOLD>PICKED_UP": "It is still being booked and was never delivered.",
  "HOLD>HOLD_EXPIRED": "A cart is released by the clock; only a staff hold ends as Hold Expired.",
  "PENDING_PAYMENT>PICKED_UP": NOT_DELIVERED,
  "CONFIRMED>HOLD": "A booked order does not go back to being a phone or website cart.",
  "CONFIRMED>PICKED_UP": NOT_DELIVERED,
  "CONFIRMED>ON_HOLD": "It is already booked, so it can't be put on hold.",
  "CONFIRMED>HOLD_EXPIRED": ONLY_ON_HOLD,
  "DELIVERED>HOLD": OUT,
  "DELIVERED>PENDING_PAYMENT": "It is out with the customer; collect a balance with a payment, not a status.",
  "DELIVERED>CANCELLED": "It was already delivered, so it can't be cancelled; handle a refund on the order.",
  "DELIVERED>ON_HOLD": OUT,
  "DELIVERED>HOLD_EXPIRED": ONLY_ON_HOLD,
  "PICKED_UP>HOLD": FINISHED,
  "PICKED_UP>PENDING_PAYMENT": FINISHED,
  "PICKED_UP>CONFIRMED": "It would skip Delivered; move it back to Delivered first.",
  "PICKED_UP>CANCELLED": "The rental is finished, so it can't be cancelled; handle a refund on the order.",
  "PICKED_UP>ON_HOLD": FINISHED,
  "PICKED_UP>HOLD_EXPIRED": ONLY_ON_HOLD,
  "CANCELLED>PICKED_UP": "It was never delivered; book it again first.",
  "CANCELLED>HOLD_EXPIRED": ONLY_ON_HOLD,
  "NEEDS_ATTENTION>HOLD": "It is waiting for staff; confirm it, cancel it or move it to Awaiting Payment.",
  "NEEDS_ATTENTION>PICKED_UP": NOT_DELIVERED,
  "NEEDS_ATTENTION>ON_HOLD": "It is waiting for staff, so it can't be put on hold.",
  "NEEDS_ATTENTION>HOLD_EXPIRED": ONLY_ON_HOLD,
  "ON_HOLD>HOLD": "A staff hold does not go back to being a phone or website cart.",
  "ON_HOLD>DELIVERED": "It is only on hold; book it and confirm it first.",
  "ON_HOLD>PICKED_UP": "It is only on hold and was never delivered.",
  "HOLD_EXPIRED>HOLD": "The hold ended; put it on hold again or book it instead.",
  "HOLD_EXPIRED>DELIVERED": "The hold ended; book it and confirm it first.",
  "HOLD_EXPIRED>PICKED_UP": "The hold ended and it was never delivered.",
};

export const isAllowedChange = (from: string, to: string) => from === to || Boolean((ALLOWED as Record<string, readonly string[]>)[from]?.includes(to));

/** The refusal message for this change, or null when it is allowed (by the table, whatever the switch). */
export function statusChangeRefusal(from: string, to: string): string | null {
  if (isAllowedChange(from, to)) return null;
  const words = (s: string) => STATUS_WORDS[s as OrderStatus] ?? s;
  const why = REFUSED_REASON[`${from}>${to}`];
  return `An order cannot go from ${words(from)} to ${words(to)}.${why ? ` ${why}` : ""}`;
}

export async function statusRulesOn(): Promise<boolean> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return s.orderStatusRulesOn === true || s.orderStatusRulesOn === "true";
}

/**
 * With the switch on: is this change allowed? Refused = the message (and an "order.status_refused" audit line). Off, or
 * allowed: null. `from` is read from the order when not given.
 */
export async function checkStatusChange(
  orderId: number,
  to: OrderStatus,
  ctx: { from?: string | null; by?: number | null; via?: "admin" | "phone" | "website" | "system" } = {},
): Promise<string | null> {
  if (!(await statusRulesOn())) return null;
  let from = ctx.from ?? null;
  if (!from) from = (await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1))[0]?.status ?? null;
  if (!from) return null;
  const message = statusChangeRefusal(from, to);
  if (!message) return null;
  await db.insert(schema.auditLog).values({ userId: ctx.by ?? null, action: "order.status_refused", entityType: "order", entityId: String(orderId), before: { status: from }, after: { from, to, message, via: ctx.via ?? "system" } });
  return message;
}

/** Every pair of statuses is either allowed or has a reason (checked by the tests). */
export const ALL_STATUSES = ORDER_STATUSES;
