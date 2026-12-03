"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";
import { getSettings, saveSetting } from "@/lib/settings";
import { bookReportBases, cleanCustomBookReports, customBookReports, type CustomBookReport } from "@/lib/custom-book-reports";

export type BookReportsResult = { ok: boolean; message: string };

/** Item 71, Bookkeeping part (new plan, Abraham, Dec 2, 2026): the Owner's own bookkeeping reports. Owner only, logged. */
export async function saveCustomBookReportsAction(list: CustomBookReport[]): Promise<BookReportsResult> {
  const me = await requireOwner("/admin/bookkeeping");
  const r = cleanCustomBookReports(list, await bookReportBases(todayISO()));
  if (r.error) return { ok: false, message: r.error };
  const before = customBookReports((await getSettings()) as unknown as Record<string, unknown>);
  if (JSON.stringify(before) === JSON.stringify(r.list)) return { ok: true, message: "No changes." };
  await saveSetting("customBookReports" as never, JSON.stringify(r.list) as never, me.userId ?? null, "Bookkeeping: Reports");
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.custom_book_reports_saved", entityType: "settings", entityId: "book-reports", before: { reports: before }, after: { reports: r.list } });
  revalidatePath("/admin/bookkeeping");
  return { ok: true, message: "Saved the reports." };
}

export async function undoCustomBookReportsAction(): Promise<BookReportsResult> {
  const me = await requireOwner("/admin/bookkeeping");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["customBookReports"] as never, me.userId ?? null, "Bookkeeping: Reports");
  revalidatePath("/admin/bookkeeping");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
