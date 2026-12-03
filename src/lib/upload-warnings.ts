import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { UPLOAD_CHECK_FAILED } from "@/lib/audio-check";

/** M5 alternative: recording id -> the automatic check's warning, for the given uploads that failed it. */
export async function uploadWarnings(recordingIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!recordingIds.length) return out;
  const rows = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, UPLOAD_CHECK_FAILED), eq(schema.auditLog.entityType, "recording_slot")))
    .orderBy(desc(schema.auditLog.id))
    .limit(500);
  const want = new Set(recordingIds);
  for (const r of rows) {
    const a = r.after as { recordingId?: number; reason?: string } | null;
    if (a?.recordingId && want.has(a.recordingId) && !out.has(a.recordingId)) out.set(a.recordingId, a.reason ?? "The file did not pass the check.");
  }
  return out;
}
