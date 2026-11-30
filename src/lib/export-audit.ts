import { db, schema } from "@/lib/db";

/**
 * Deep check Nov 29 08:58 D23: every report download leaves a line in the Activity log (who, which report, the filters),
 * as the backup and Directory downloads already did. A failure to log never stops the download.
 */
export async function logExport(userId: number | null, report: string, details: Record<string, unknown> = {}) {
  await db
    .insert(schema.auditLog)
    .values({ userId, action: "report.downloaded", entityType: "report", entityId: report.slice(0, 100), after: details })
    .catch(() => null);
}
