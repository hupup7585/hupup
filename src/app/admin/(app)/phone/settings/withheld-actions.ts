"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { BLOCKED_ACTIONS } from "@/lib/ivr/caller-filter";
import { PROMPTS } from "@/lib/ivr/prompts";

/* New plan 9C item 32 (Abraham, Dec 2, 2026): withheld caller IDs and what blocked callers get. Owner only; every value
   checked before anything is saved; in the settings history; Undo on the page. */
const KEYS = ["phoneWithheldList", "phoneBlockedAction", "phoneBlockedLine"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "km")}#blocked-callers`);

export async function saveBlockedCallersAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const words = String(form.get("phoneWithheldList") ?? "").split(/[\n,]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  for (const w of words) if (!/^(\+?\d{3,15}|[a-z][a-z -]{1,30})$/.test(w)) back(`Not saved: "${w}" is not a word or a number.`);
  const action = String(form.get("phoneBlockedAction") ?? "").trim();
  if (!(BLOCKED_ACTIONS as readonly string[]).includes(action)) back("Not saved: choose a busy signal, a line or the voicemail.");
  const line = String(form.get("phoneBlockedLine") ?? "").trim();
  if (line && !(line in PROMPTS)) back(`Not saved: "${line}" is not a recording slot. Use a slot name from Hotline Prompts.`);
  if (action === "line" && !line) back("Not saved: a line needs a recording slot.");
  const next: Record<string, string> = { phoneWithheldList: [...new Set(words)].join("\n"), phoneBlockedAction: action, phoneBlockedLine: line };
  const now = (await getSettings()) as Record<string, unknown>;
  const changed = KEYS.filter((k) => String(now[k] ?? "") !== next[k]);
  for (const k of changed) await saveSetting(k as keyof Settings, next[k] as never, owner.userId, "Phone settings: blocked and withheld callers");
  revalidatePath("/admin/phone/settings");
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoBlockedCallersAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: blocked and withheld callers");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
