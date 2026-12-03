import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026), the Owner authorization page and rule 4 (P0-1): one guard that every money action
 * calls right before money moves (Payments calls it inside refundOrder, and later Charge Card Now). Books owns this file;
 * Payments owns the calls.
 *
 * Books Options, "Money Guard": "" (today) off: does nothing. "on": stops the action unless
 *  - the person is the Owner (an active Owner account; no person = a job, webhook or service account: stopped), and
 *  - when an approval number is given (a refund request the Owner approved), it is that exact request: being refunded
 *    now (claimed once), the same order and the same amount.
 * Missing, used, unclear or different = stop. Nothing here moves money.
 */
export type MoneyAction = "refund" | "charge";
export class MoneyApprovalError extends Error {}

export async function moneyGuardOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMoneyGuard")) === "on";
}

export async function requireMoneyApproval(action: MoneyAction, p: { orderId: number; amountCents: number; userId: number | null; approvalId?: number | null }): Promise<void> {
  if (!(await moneyGuardOn())) return;
  const stop = async (why: string): Promise<never> => {
    await db.insert(schema.auditLog).values({ userId: p.userId, action: "money.guard_stopped", entityType: "order", entityId: String(p.orderId), after: { action, amountCents: p.amountCents, approvalId: p.approvalId ?? null, why } }).catch(() => undefined);
    throw new MoneyApprovalError(`Stopped: ${why} Nothing was ${action === "refund" ? "refunded" : "charged"}.`);
  };
  if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) return stop("the amount is not clear.");
  if (!p.userId) return stop("only the Owner can approve this, and no person approved it.");
  const [u] = await db.select({ role: schema.adminUsers.role, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, p.userId));
  if (!u || u.role !== "owner" || u.active === false) return stop("only the Owner can approve this.");
  if (p.approvalId != null) {
    if (action !== "refund") return stop("that approval is not for this action.");
    const [r] = await db.select().from(schema.refundRequests).where(and(eq(schema.refundRequests.id, p.approvalId), eq(schema.refundRequests.status, "approving")));
    if (!r) return stop("the approval is missing or already used.");
    if (r.orderId !== p.orderId || r.amountCents !== p.amountCents) return stop("the approval is for a different order or amount.");
  }
}
