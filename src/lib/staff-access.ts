import { and, eq, isNotNull, lte, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { isValidISO } from "@/lib/dates";

/**
 * New plan WF-13-6 (Website-First p.9: "time-limited support access", Dec 3, 2026). The Owner gives a staff account an
 * end day (for example a helper or an outside support person). While the switch supportAccessOn is on, from that moment
 * the account is signed out everywhere and can't open Admin; the daily job also ends its sessions. Every grant, change
 * and ending is in the Activity log. Off (default) = as today: the date is kept but does nothing. Never the Owner.
 */
export async function supportAccessOn(): Promise<boolean> {
  return ((await getSettings()) as { supportAccessOn?: unknown }).supportAccessOn === true;
}

/** The end of the given New York day (11:59:59 PM Eastern), as a moment. */
export function endOfDayEastern(iso: string): Date {
  const noonUtc = new Date(`${iso}T12:00:00Z`);
  const ny = new Date(noonUtc.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const offsetMs = noonUtc.getTime() - ny.getTime(); // New York is behind UTC by this much
  return new Date(new Date(`${iso}T23:59:59Z`).getTime() + offsetMs);
}

/** Set (a day) or clear (blank) when this staff member's access ends. Owner accounts never end. */
export async function setAccessEnd(userId: number, day: string, byUserId: number | null): Promise<{ ok: boolean; message: string }> {
  const [u] = await db.select({ id: schema.adminUsers.id, role: schema.adminUsers.role, name: schema.adminUsers.name, was: schema.adminUsers.accessExpiresAt }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  if (!u) return { ok: false, message: "Staff member not found." };
  if (u.role === "owner") return { ok: false, message: "The Owner's access never ends." };
  const clear = !day.trim();
  if (!clear && !isValidISO(day)) return { ok: false, message: "Pick the last day of access." };
  const at = clear ? null : endOfDayEastern(day);
  await db.update(schema.adminUsers).set({ accessExpiresAt: at }).where(eq(schema.adminUsers.id, userId));
  await db.insert(schema.auditLog).values({ userId: byUserId, action: clear ? "staff.access_end_cleared" : "staff.access_end_set", entityType: "admin_user", entityId: String(userId), before: { accessExpiresAt: u.was?.toISOString() ?? null }, after: { name: u.name, accessExpiresAt: at?.toISOString() ?? null, lastDay: clear ? null : day } });
  return { ok: true, message: clear ? `${u.name}: access has no end day.` : `${u.name}: access ends at the end of ${day}.` };
}

/** Daily job: end the sessions of accounts whose access ended (only while the switch is on). Logged once per account. */
export async function endExpiredAccess(now = new Date()): Promise<number> {
  if (!(await supportAccessOn())) return 0;
  const due = await db
    .select({ id: schema.adminUsers.id, name: schema.adminUsers.name, at: schema.adminUsers.accessExpiresAt })
    .from(schema.adminUsers)
    .where(and(isNotNull(schema.adminUsers.accessExpiresAt), lte(schema.adminUsers.accessExpiresAt, now), ne(schema.adminUsers.role, "owner")));
  const { revokeSessions } = await import("@/lib/auth");
  let ended = 0;
  for (const u of due) {
    const open = await db.select({ id: schema.adminSessions.id }).from(schema.adminSessions).where(eq(schema.adminSessions.userId, u.id)).limit(1);
    if (!open.length) continue;
    await revokeSessions(u.id);
    await db.insert(schema.auditLog).values({ userId: null, action: "staff.access_ended", entityType: "admin_user", entityId: String(u.id), after: { name: u.name, accessExpiresAt: u.at?.toISOString() ?? null } });
    ended++;
  }
  return ended;
}
