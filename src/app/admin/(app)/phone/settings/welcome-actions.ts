"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { WELCOME_CALLS_MAX, WELCOME_DAYS_MAX } from "@/lib/welcome-back";

/* New plan 9C item 28 (Abraham, Dec 2, 2026): welcome back. Owner only; every value checked before anything is saved; in
   the settings history; Undo on the page. */
const KEYS = ["phoneWelcomeBackOn", "phoneWelcomeBackCalls", "phoneWelcomeBackDays"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "wm")}#welcome-back`);

export async function saveWelcomeBackAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const calls = Number(String(form.get("phoneWelcomeBackCalls") ?? "").trim());
  if (!(Number.isInteger(calls) && calls >= 1 && calls <= WELCOME_CALLS_MAX)) back(`Not saved: the earlier calls counted must be a whole number from 1 to ${WELCOME_CALLS_MAX}.`);
  const days = Number(String(form.get("phoneWelcomeBackDays") ?? "").trim());
  if (!(Number.isInteger(days) && days >= 0 && days <= WELCOME_DAYS_MAX)) back(`Not saved: the days back must be a whole number from 0 to ${WELCOME_DAYS_MAX} (0 = no limit).`);
  const next: Record<string, unknown> = { phoneWelcomeBackOn: form.get("phoneWelcomeBackOn") === "on", phoneWelcomeBackCalls: String(calls), phoneWelcomeBackDays: String(days) };
  const now = (await getSettings()) as Record<string, unknown>;
  const changed = KEYS.filter((k) => String(now[k]) !== String(next[k]));
  for (const k of changed) await saveSetting(k as keyof Settings, next[k] as never, owner.userId, "Phone settings: welcome back");
  revalidatePath("/admin/phone/settings");
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoWelcomeBackAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: welcome back");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
