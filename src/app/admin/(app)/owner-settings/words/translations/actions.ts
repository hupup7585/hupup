"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { msgQuery } from "@/lib/url-message";

const AT = "\u0023"; // the link mark that jumps to the word's own box

/** A838: save one translation (Owner only, only while translationsOn is on). saveTranslation writes the audit log. */
export async function saveTranslationAction(f: FormData) {
  const owner = await requireOwner("/admin/owner-settings/words/translations");
  const id = String(f.get("id") ?? "");
  const { getSettings } = await import("@/lib/settings");
  const T = await import("@/lib/word-translations");
  let msg = "Saved.";
  let good = true;
  if (!T.translationRules((await getSettings()) as unknown as Record<string, unknown>).on) {
    msg = "Translations are Off (Settings).";
    good = false;
  } else {
    // recorded: saveTranslation writes the auditLog row (words.translation_saved or words.translation_removed)
    const bad = await T.saveTranslation(id, String(f.get("text") ?? ""), { userId: owner.userId ?? null });
    if (bad) {
      msg = `Not saved: ${bad}`;
      good = false;
    }
  }
  revalidatePath("/admin/owner-settings/words/translations");
  redirect(`/admin/owner-settings/words/translations?${msgQuery(msg, good ? "ok" : "err")}${AT}${encodeURIComponent(id)}`);
}
