"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { cleanCustomReports, customReports, type CustomReport } from "@/lib/custom-reports";

export type ReportsResult = { ok: boolean; message: string };

/** Item 71 (new plan, Abraham, Dec 2, 2026): save the Owner's reports. Owner only, checked, logged; undo below. */
export async function saveCustomReportsAction(list: CustomReport[]): Promise<ReportsResult> {
  const me = await requireOwner("/admin/reports");
  const r = cleanCustomReports(list);
  if (r.error) return { ok: false, message: r.error };
  const before = customReports((await getSettings()) as unknown as Record<string, unknown>);
  if (JSON.stringify(before) === JSON.stringify(r.list)) return { ok: true, message: "No changes." };
  await saveSetting("customReports" as never, JSON.stringify(r.list) as never, me.userId ?? null, "Reports");
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.custom_reports_saved", entityType: "settings", entityId: "reports", before: { reports: before }, after: { reports: r.list } });
  revalidatePath("/admin/reports");
  return { ok: true, message: "Saved the reports." };
}

export async function undoCustomReportsAction(): Promise<ReportsResult> {
  const me = await requireOwner("/admin/reports");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["customReports"] as never, me.userId ?? null, "Reports");
  revalidatePath("/admin/reports");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
