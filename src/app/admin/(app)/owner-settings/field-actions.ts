"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { configDef } from "@/lib/config-registry";
import { ConfigError, publishDraft, resetToOriginal, saveDraft, undoLast } from "@/lib/config-versions";
import { msgQuery } from "@/lib/url-message";

/**
 * One setting changed from a Settings page (Abraham, Nov 28-29, 2026): Save is the Owner's approval, so it is live at
 * once; Undo last change steps back one change per press; Reset to original puts back the first value. All through the
 * settings history (who, when, old, new) and the audit log. Only settings that All settings may edit (checked again).
 */
const BACK = new Set(["/admin/owner-settings/payment-link"]);
async function run(f: FormData, fn: (key: string, userId: number | null) => Promise<{ id: number }>, ok: string) {
  const owner = await requireOwner("/admin/owner-settings");
  const key = String(f.get("key") ?? "");
  const back = BACK.has(String(f.get("back") ?? "")) ? String(f.get("back")) : "/admin/owner-settings";
  let msg = ok;
  let good = true;
  try {
    const def = configDef(key);
    if (!def || def.mode !== "edit") throw new ConfigError("This setting can't be changed here.");
    const draft = await fn(key, owner.userId);
    await publishDraft(key, draft.id, owner.userId, { approveWords: true });
  } catch (e) {
    good = false;
    msg = e instanceof ConfigError ? `Not saved: ${e.message}` : "Not saved: something went wrong. Nothing changed.";
    if (!(e instanceof ConfigError)) console.error("settings field action failed", e);
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  redirect(`${back}?${msgQuery(msg, good ? "ok" : "err")}`);
}

export async function saveFieldAction(f: FormData) {
  const text = String(f.get("value") ?? "").replace(/\r\n?/g, "\n").trim();
  await run(f, (key, u) => saveDraft(key, text, u, "Changed in Settings"), "Saved. It is live now.");
}
export async function undoFieldAction(f: FormData) {
  await run(f, (key, u) => undoLast(key, u), "The value from before the last change is back.");
}
export async function resetFieldAction(f: FormData) {
  await run(f, (key, u) => resetToOriginal(key, u), "The original is back.");
}
