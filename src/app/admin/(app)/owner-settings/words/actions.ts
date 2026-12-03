"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { ConfigError, publishDraft, resetToOriginal, saveDraft, undoLast } from "@/lib/config-versions";
import { WORD_KEY, checkWords, wordDef } from "@/lib/customer-words";
import { msgQuery } from "@/lib/url-message";

/**
 * Settings > Wording (Abraham, Nov 28, 2026, 11:40 and 11:41 PM): the Owner's own words. Saving is the Owner's
 * approval, so a change is live at once; it goes through the settings history (who, when, old, new), so Undo last
 * change steps back and Reset to original puts back today's words. Every change is in the audit log.
 */
async function run(section: string, id: string, fn: (key: string, userId: number | null) => Promise<{ id: number } | null>, ok: string) {
  const owner = await requireOwner("/admin/owner-settings/words");
  const key = WORD_KEY(id);
  let msg = ok;
  let good = true;
  try {
    if (!wordDef(id)) throw new ConfigError("Unknown text.");
    const draft = await fn(key, owner.userId);
    if (draft) await publishDraft(key, draft.id, owner.userId, { approveWords: true });
  } catch (e) {
    good = false;
    msg = e instanceof ConfigError ? `Not saved: ${e.message}` : "Not saved: something went wrong. The words did not change.";
    if (!(e instanceof ConfigError)) console.error("words action failed", e);
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  const at = "\u0023"; // the link mark that jumps to the text's own box
  redirect(`/admin/owner-settings/words?section=${encodeURIComponent(section)}&${msgQuery(msg, good ? "ok" : "err")}${at}${encodeURIComponent(id)}`);
}

export async function saveWordsAction(f: FormData) {
  const id = String(f.get("id") ?? "");
  const text = String(f.get("text") ?? "").replace(/\r/g, "").trim();
  await run(String(f.get("section") ?? ""), id, async (key, u) => {
    const bad = checkWords(id, text);
    if (bad) throw new ConfigError(bad);
    return saveDraft(key, text, u, "Changed in Settings > Wording");
  }, "Saved. Customers see the new words now.");
}
export async function undoWordsAction(f: FormData) {
  await run(String(f.get("section") ?? ""), String(f.get("id") ?? ""), (key, u) => undoLast(key, u), "The words from before the last change are back.");
}
export async function resetWordsAction(f: FormData) {
  await run(String(f.get("section") ?? ""), String(f.get("id") ?? ""), (key, u) => resetToOriginal(key, u), "The original words are back.");
}
