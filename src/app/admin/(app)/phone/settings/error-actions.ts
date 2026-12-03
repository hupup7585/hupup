"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { ERROR_ACTIONS } from "@/lib/error-steps";
import { PROMPTS } from "@/lib/ivr/prompts";

/* New plan 9C item 31 (Abraham, Dec 2, 2026): what the phone does on a system error. Owner only; every value checked
   before anything is saved; in the settings history; Undo on the page. */
const KEYS = ["phoneErrorLine", "phoneErrorAction", "phoneUnknownStepLine", "phoneUnknownStepAction"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "em")}#errors`);

export async function saveErrorStepsAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const next: Record<string, string> = {};
  for (const k of KEYS) {
    const v = String(form.get(k) ?? "").trim();
    if (k.endsWith("Line")) {
      if (!(v in PROMPTS)) back(`Not saved: "${v || "(blank)"}" is not a recording slot. Use a slot name from Hotline Prompts.`);
    } else if (!(ERROR_ACTIONS as readonly string[]).includes(v)) back("Not saved: choose hang up, ring the operator, voicemail or the main menu.");
    next[k] = v;
  }
  const now = (await getSettings()) as Record<string, unknown>;
  const changed = KEYS.filter((k) => String(now[k]) !== next[k]);
  for (const k of changed) await saveSetting(k as keyof Settings, next[k] as never, owner.userId, "Phone settings: errors");
  revalidatePath("/admin/phone/settings");
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoErrorStepsAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: errors");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
