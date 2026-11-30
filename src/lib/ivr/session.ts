import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { CallData } from "@/lib/db/schema";
import { isPreviewCall } from "@/lib/ivr/preview";

const { callSessions } = schema;

export type CallSession = typeof callSessions.$inferSelect;

export async function ensureSession(callSid: string, from: string | null): Promise<CallSession> {
  // Admin preview (Test this screen): nothing is saved
  if (isPreviewCall(callSid)) return { callSid, fromNumber: from, orderId: null, data: {}, status: "in_progress", outcome: null, startedAt: new Date() } as unknown as CallSession;
  const [row] = await db
    .insert(callSessions)
    .values({ callSid, fromNumber: from })
    .onConflictDoNothing()
    .returning();
  if (row) return row;
  const [existing] = await db.select().from(callSessions).where(eq(callSessions.callSid, callSid));
  return existing;
}

export async function getSession(callSid: string): Promise<CallSession | null> {
  if (isPreviewCall(callSid)) return null;
  const [s] = await db.select().from(callSessions).where(eq(callSessions.callSid, callSid));
  return s ?? null;
}

export async function updateSession(
  callSid: string,
  patch: Partial<Omit<CallSession, "callSid" | "data">> & { data?: Partial<CallData> },
  current?: CallSession | null,
) {
  const base = current ?? (isPreviewCall(callSid) ? null : await getSession(callSid));
  const data = patch.data ? { ...(base?.data ?? {}), ...patch.data } : undefined;
  const { data: _ignored, ...rest } = patch;
  // Hark's bug check, Nov 26, 2026, bug 1: the session object passed in is kept in step with what was written, so a
  // second write in the same request (e.g. oceanOffered after the first balloon) never puts back old cart data
  if (current) {
    Object.assign(current, rest);
    if (data) current.data = data;
  }
  if (isPreviewCall(callSid)) return;
  // Deep check Nov 30 03:00 Z28 / Z29: only the keys this step changed are written, merged into what the database holds
  // at that moment (a key set to undefined is removed), so a callback that ran on an older copy of the call (the call
  // recording, a speech partial, a recording status) never puts back old values or erases what a caller step just saved
  // (e.g. cartLeft)
  const keys = patch.data ? Object.entries(patch.data) : [];
  const removed = keys.filter(([, v]) => v === undefined).map(([k]) => k);
  const kept = Object.fromEntries(keys.filter(([, v]) => v !== undefined));
  const merged = patch.data
    ? sql`(COALESCE(${callSessions.data}, '{}'::jsonb)${removed.length ? sql` - ARRAY[${sql.join(removed.map((k) => sql`${k}`), sql`, `)}]::text[]` : sql``}) || ${JSON.stringify(kept)}::jsonb`
    : undefined;
  if (!Object.keys(rest).length && !merged) return;
  await db
    .update(callSessions)
    .set({ ...rest, ...(merged ? { data: merged } : {}) })
    .where(eq(callSessions.callSid, callSid));
}
