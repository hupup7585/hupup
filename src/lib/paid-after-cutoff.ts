import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Decision 14 (Nov 30, 2026, 10:47 PM ET, final): a customer who opened the Sola card page before the Shabbes / Yom Tov
 * cut-off but whose payment came in AFTER it is flagged to the Owner, never silently accepted. The main phone session
 * records the payment, keeps the hold and sets the order to NEEDS_ATTENTION with the reason "paid_after_cutoff" (and
 * emails the Owner after havdalah). Here: the red tag and its explanation in Admin, and the Owner's Confirm / Cancel.
 */
export const PAID_AFTER_CUTOFF_REASON = "paid_after_cutoff";
export const PAID_AFTER_CUTOFF_TAG = "Paid after Shabbes cut-off - Owner review";
export const PAID_AFTER_CUTOFF_EXPLAIN = "This customer paid after our Shabbes or Yom Tov closing time. Please review before confirming.";

/** The reason saved with NEEDS_ATTENTION (the reason itself, or a reason that starts with it). */
export const isPaidAfterCutoff = (reason: string | null | undefined) => {
  const r = String(reason ?? "").trim();
  return r === PAID_AFTER_CUTOFF_REASON || r.startsWith(`${PAID_AFTER_CUTOFF_REASON}:`) || r.startsWith(`${PAID_AFTER_CUTOFF_REASON} `);
};

const eastern = (d = new Date()) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

/**
 * The Owner's review: Confirm (the booking goes ahead) or Cancel (the booking is cancelled and its items freed; the
 * payment stays recorded, so a refund is made in Sola). Only for an order still flagged. Logged who and when, Eastern.
 */
export async function reviewPaidAfterCutoff(orderId: number, choice: "confirm" | "cancel", userId: number | null): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const { latestAttentionReason } = await import("@/lib/status-history");
  if (o.status !== "NEEDS_ATTENTION" || !isPaidAfterCutoff(await latestAttentionReason(orderId))) return { ok: false, message: "This order is not waiting for the Owner's review any more." };
  const { setOrderStatus } = await import("@/lib/orders");
  if (choice === "confirm") {
    await setOrderStatus(orderId, "CONFIRMED", { holdExpiresAt: null }, { reason: "Paid after the Shabbes / Yom Tov cut-off: confirmed by the Owner", userId });
  } else {
    await setOrderStatus(orderId, "CANCELLED", { holdExpiresAt: null }, { reason: "Paid after the Shabbes / Yom Tov cut-off: cancelled by the Owner (refund the payment in Sola)", userId });
  }
  await db.insert(schema.auditLog).values({ userId, action: choice === "confirm" ? "order.paid_after_cutoff_confirmed" : "order.paid_after_cutoff_cancelled", entityType: "order", entityId: String(orderId), after: { paidCents: o.paidCents, at: eastern() } });
  return { ok: true, message: choice === "confirm" ? "Confirmed. The booking goes ahead." : "Cancelled. The items are free again. The payment is still recorded: refund it in Sola." };
}
