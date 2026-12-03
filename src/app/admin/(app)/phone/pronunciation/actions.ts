"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { DEFAULT_PRONUNCIATIONS, cleanPronunciations, pronunciationList, type Pronunciation } from "@/lib/pronunciation";

export type PronResult = { ok: boolean; message: string };

/** Item 73 (new plan, Abraham, Dec 2, 2026): the pronunciation list. Owner only, checked, logged; undo below. */
export async function savePronunciationsAction(list: Pronunciation[]): Promise<PronResult> {
  const me = await requireOwner("/admin/phone/pronunciation");
  const r = cleanPronunciations(list);
  if (r.error) return { ok: false, message: r.error };
  const before = pronunciationList((await getSettings()) as unknown as Record<string, unknown>);
  if (JSON.stringify(before) === JSON.stringify(r.list)) return { ok: true, message: "No changes." };
  // today's list is stored as empty, so "nothing changed" stays exactly today's behavior
  const value = JSON.stringify(r.list) === JSON.stringify(DEFAULT_PRONUNCIATIONS) ? "" : JSON.stringify(r.list);
  await saveSetting("pronunciations" as never, value as never, me.userId ?? null, "Phone: Pronunciation");
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.pronunciations_saved", entityType: "settings", entityId: "pronunciations", before: { list: before }, after: { list: r.list } });
  revalidatePath("/admin/phone/pronunciation");
  return { ok: true, message: "Saved the list." };
}

export async function undoPronunciationsAction(): Promise<PronResult> {
  const me = await requireOwner("/admin/phone/pronunciation");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["pronunciations"] as never, me.userId ?? null, "Phone: Pronunciation");
  revalidatePath("/admin/phone/pronunciation");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
