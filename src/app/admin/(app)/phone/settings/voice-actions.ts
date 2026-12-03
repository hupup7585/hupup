"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { TWILIO_CHIRP3_HD } from "@/lib/config";

/* New plan 9C item 30 (Abraham, Dec 2, 2026): the hotline voice for lines with no recording. Only the Chirp3 HD voices
   Twilio accepts (the same kind as Puck, so a wrong voice can never drop a call). Owner only; in the settings history;
   Undo on the page. */
const KEYS = ["hotlineVoice", "hotlineVoiceRate"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "vm")}#hotline-voice`);

export async function saveHotlineVoiceAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const v = String(form.get("hotlineVoice") ?? "").trim();
  if (v && !TWILIO_CHIRP3_HD.some((n) => v === `Google.en-US-Chirp3-HD-${n}`)) back("Not saved: choose one of the voices on the list.");
  const rateRaw = String(form.get("hotlineVoiceRate") ?? "1").trim() || "1";
  const rate = Number(rateRaw);
  if (!(Number.isFinite(rate) && rate >= 0.75 && rate <= 1.5)) back("Not saved: the speed must be from 0.75 to 1.5 (1 is normal).");
  const now = (await getSettings()) as Record<string, unknown>;
  const next: Record<string, string> = { hotlineVoice: v, hotlineVoiceRate: String(Math.round(rate * 20) / 20) };
  const changed = KEYS.filter((k) => String(now[k] ?? "") !== next[k]);
  for (const k of changed) await saveSetting(k, next[k], owner.userId, "Phone settings: hotline voice");
  revalidatePath("/admin/phone/settings");
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoHotlineVoiceAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: hotline voice");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
