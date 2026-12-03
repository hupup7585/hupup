import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Payments deep check (Dec 2, 2026) item 23: the Stripe event store. Each event id is kept in the activity log
 * (stripe.event: processing, done or failed). A repeat of a done event, or of one still being handled (under 10
 * minutes), is not handled again; a failed one, or one stuck over 10 minutes, is. Claimed under a lock, so two copies
 * at the same moment are handled once.
 */
export const STRIPE_EVENT_ACTION = "stripe.event";
const STUCK_MS = 10 * 60_000;

export async function claimStripeEvent(id: string, type: string, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`stripe-event:${id}`}))`);
    const [row] = await tx
      .select({ id: schema.auditLog.id, after: schema.auditLog.after, at: schema.auditLog.createdAt })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, STRIPE_EVENT_ACTION), eq(schema.auditLog.entityId, id)))
      .orderBy(desc(schema.auditLog.id))
      .limit(1);
    const status = (row?.after as { status?: string } | null)?.status;
    if (status === "done") return false;
    if (status === "processing" && row && now.getTime() - row.at.getTime() < STUCK_MS) return false;
    await tx.insert(schema.auditLog).values({ action: STRIPE_EVENT_ACTION, entityType: "stripe_event", entityId: id, after: { status: "processing", type } });
    return true;
  });
}

export async function finishStripeEvent(id: string, status: "done" | "failed") {
  const [row] = await db.select({ id: schema.auditLog.id, after: schema.auditLog.after }).from(schema.auditLog).where(and(eq(schema.auditLog.action, STRIPE_EVENT_ACTION), eq(schema.auditLog.entityId, id))).orderBy(desc(schema.auditLog.id)).limit(1);
  if (row) await db.update(schema.auditLog).set({ after: { ...(row.after as Record<string, unknown>), status } }).where(eq(schema.auditLog.id, row.id));
}
