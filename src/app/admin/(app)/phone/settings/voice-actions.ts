"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { TWILIO_CHIRP3_HD } from "@/lib/config";

/* New plan 9C item 30 (Abraham, Dec 2, 2026): the hotline voice for lines with no recording. Only the Chirp3 HD voices
   Twilio accepts (the same kind as Puck, so a wrong voice can never drop a call). Owner only; in the settings history;
   Undo on the page. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "vm")}#hotline-voice`);

export async function saveHotlineVoiceAction(form: FormData) {
  const owner = await requireOwner();
  const v = String(form.get("hotlineVoice") ?? "").trim();
  if (v && !TWILIO_CHIRP3_HD.some((n) => v === `Google.en-US-Chirp3-HD-${n}`)) back("Not saved: choose one of the voices on the list.");
  await saveSetting("hotlineVoice", v, owner.userId, "Phone settings: hotline voice");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoHotlineVoiceAction() {
  const owner = await requireOwner();
  const r = await undoLastSettingsChange(["hotlineVoice"], owner.userId, "Phone settings: hotline voice");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
