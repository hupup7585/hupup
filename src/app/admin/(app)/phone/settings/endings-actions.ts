"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { ENDINGS_MAX } from "@/lib/email-endings";
import { validDomain } from "@/lib/ivr/catalog-keys";

/* New plan 9C item 27 (Abraham, Dec 2, 2026): the keypad email endings (add, remove, reorder). Owner only; checked before
   anything is saved; in the settings history; Undo on the page. */
const KEYS = ["phoneEmailEndings"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "xm")}#email-endings`);

export async function saveEmailEndingsAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const list = [...new Set(String(form.get("phoneEmailEndings") ?? "").split(/[\n,]+/).map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
  if (!list.length) back("Not saved: add at least one ending.");
  if (list.length > ENDINGS_MAX) back(`Not saved: at most ${ENDINGS_MAX} endings (keys 1 to ${ENDINGS_MAX}; the next key types another ending).`);
  for (const d of list) if (!validDomain(d)) back(`Not saved: "${d}" is not an email ending (like gmail.com).`);
  const next = list.join("\n");
  if (String((await getSettings()).phoneEmailEndings) === next) back("Nothing changed.");
  await saveSetting("phoneEmailEndings", next, owner.userId, "Phone settings: email endings");
  revalidatePath("/admin/phone/settings");
  back("Saved.");
}

export async function undoEmailEndingsAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: email endings");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
