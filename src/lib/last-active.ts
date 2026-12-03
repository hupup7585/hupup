import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Phase 1 item O3 (checklist 608 "last online"; Website-First p9 §13 "login audit"). With the switch
 * "staffLastActiveOn" on (off by default), each staff member's last use of Admin is kept, at most one write per
 * 5 minutes (the condition is in the database update itself, so two pages at once still write once).
 */
export const LAST_ACTIVE_STEP_MS = 5 * 60_000;

export async function touchLastActive(userId: number, last: Date | null, now = new Date()) {
  if (last && now.getTime() - last.getTime() < LAST_ACTIVE_STEP_MS) return false;
  const { getSettings } = await import("@/lib/settings");
  if ((await getSettings()).staffLastActiveOn !== true) return false;
  const u = schema.adminUsers;
  const r = await db
    .update(u)
    .set({ lastActiveAt: now })
    .where(and(eq(u.id, userId), or(isNull(u.lastActiveAt), lt(u.lastActiveAt, new Date(now.getTime() - LAST_ACTIVE_STEP_MS)))))
    .returning({ id: u.id });
  return r.length > 0;
}
