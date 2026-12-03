import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O-06 (deep check, Dec 2, 2026): a device kept signed in is signed out after N days unused (All Settings > Sign-in >
 * keptDeviceIdleDays; blank = never, as today). No new column: a kept session's expiry is "last used + 50 years"
 * (KEPT_YEARS, as set at sign-in), so its last use is the expiry minus 50 years; each use moves it forward (at most
 * once an hour). Normal sessions (at most 24 hours) are never touched.
 */
export const KEPT_MS = 50 * 365 * 86_400_000;
const TOUCH_MS = 3_600_000;

export function idleDaysOf(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : null;
}
export const checkIdleDays = (v: string) => (!v.trim() || idleDaysOf(v) !== null ? null : "Write a whole number of days from 1 to 3650, or leave it blank (never).");

const isKept = (s: { createdAt: Date; expiresAt: Date }) => s.expiresAt.getTime() - s.createdAt.getTime() > 2 * 86_400_000;
export const lastUsedOf = (s: { expiresAt: Date }) => new Date(s.expiresAt.getTime() - KEPT_MS);

/** "ok" (move on), or "ended" (the kept session was unused too long and is now signed out). Never throws. */
export async function keptIdleCheck(s: { id: number; tokenHash: string; createdAt: Date; expiresAt: Date }, now = new Date()): Promise<"ok" | "ended"> {
  try {
    if (!isKept(s)) return "ok";
    const { getSettings } = await import("@/lib/settings");
    const days = idleDaysOf(((await getSettings()) as unknown as Record<string, unknown>).keptDeviceIdleDays);
    const last = lastUsedOf(s);
    if (days !== null && now.getTime() - last.getTime() > days * 86_400_000) {
      await db.update(schema.adminSessions).set({ expiresAt: now }).where(eq(schema.adminSessions.id, s.id));
      await db.update(schema.signIns).set({ signedOutAt: now, endReason: "idle" }).where(and(eq(schema.signIns.tokenHash, s.tokenHash), isNull(schema.signIns.signedOutAt)));
      return "ended";
    }
    if (now.getTime() - last.getTime() > TOUCH_MS) {
      const expiresAt = new Date(now.getTime() + KEPT_MS);
      await db.update(schema.adminSessions).set({ expiresAt }).where(eq(schema.adminSessions.id, s.id));
      await db.update(schema.signIns).set({ expiresAt }).where(and(eq(schema.signIns.tokenHash, s.tokenHash), isNull(schema.signIns.signedOutAt)));
    }
  } catch (e) {
    console.error("[kept idle] check failed:", (e as Error).message); // the session goes on as today
  }
  return "ok";
}
