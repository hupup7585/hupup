/**
 * CR-B85 (Complete Rental System spec 10.2, call log "direction"): the Call Log lists the incoming hotline calls; calls
 * placed from Admin (click-to-call, the phone bar) are only in the history. With Settings "More Call Statistics"
 * (callStatsMore, Off) on, the Call Log also lists these outgoing calls, each marked Outgoing. Read only.
 */
import { desc, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const OUTGOING_ACTIONS = { "phone.click_to_call": "Click-to-Call", "phone.phone_bar_call": "Phone Bar" } as const;

export type OutgoingCall = { at: Date; how: string; to: string | null; staffPhone: string | null; userId: number | null };

export async function outgoingCalls(limit = 50): Promise<OutgoingCall[]> {
  const rows = await db
    .select({ at: schema.auditLog.createdAt, action: schema.auditLog.action, after: schema.auditLog.after, userId: schema.auditLog.userId })
    .from(schema.auditLog)
    .where(inArray(schema.auditLog.action, Object.keys(OUTGOING_ACTIONS)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(Math.min(200, Math.max(1, limit)));
  return rows.map((r) => {
    const a = (r.after ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v ? v : null);
    return { at: r.at, how: OUTGOING_ACTIONS[r.action as keyof typeof OUTGOING_ACTIONS], to: str(a.customer) ?? str(a.to), staffPhone: str(a.staff), userId: r.userId };
  });
}
