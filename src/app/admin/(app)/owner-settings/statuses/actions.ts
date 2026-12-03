"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { STATUS_GROUPS, parseStatusLists, statusListToSave, type StatusEntry, type StatusGroup } from "@/lib/status-lists";

export type StatusesResult = { ok: boolean; message: string };

/** Item 44 (new plan, Abraham, Dec 2, 2026): save all four lists in one step. Owner only, checked, logged; undo below. */
export async function saveStatusListsAction(lists: Partial<Record<StatusGroup, StatusEntry[]>>): Promise<StatusesResult> {
  const me = await requireOwner("/admin/owner-settings/statuses");
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const next: Record<string, unknown> = { ...parseStatusLists(before.statusLists) };
  for (const g of Object.keys(STATUS_GROUPS) as StatusGroup[]) {
    if (!lists[g]) continue;
    const r = statusListToSave(g, lists[g]!);
    if (!r.ok) return { ok: false, message: r.message };
    if (Object.keys(r.saved).length) next[g] = r.saved;
    else delete next[g];
  }
  const value = Object.keys(next).length ? JSON.stringify(next) : "{}";
  const was = String(before.statusLists ?? "{}");
  if (JSON.stringify(parseStatusLists(was)) === JSON.stringify(parseStatusLists(value))) return { ok: true, message: "No changes." };
  await saveSetting("statusLists" as never, value as never, me.userId ?? null, "Settings: Statuses");
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.status_lists_saved", entityType: "settings", entityId: "statuses", before: { statusLists: was }, after: { statusLists: value } });
  revalidatePath("/admin/owner-settings/statuses");
  return { ok: true, message: "Saved the lists." };
}

export async function undoStatusListsAction(): Promise<StatusesResult> {
  const me = await requireOwner("/admin/owner-settings/statuses");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["statusLists"] as never, me.userId ?? null, "Settings: Statuses");
  revalidatePath("/admin/owner-settings/statuses");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
