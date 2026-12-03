"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { RING_KEYS, parseExtraLines, parseExtraRoutes } from "@/lib/ivr/routing";

/* Parked question for Abraham (Dec 2, 2026): how callers reach an added extension. Built around it: which line's
   phones each added extension rings (ringExtraRoutes). Owner only; in the settings history; Undo on the page. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m)}#extra-lines`);

export async function saveExtraRoutesAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const now = await getSettings();
  const out: Record<string, string> = {};
  for (const l of parseExtraLines(now.ringExtraLines).lines) {
    const k = String(form.get(`route_${l.number}`) ?? "");
    if (!k) continue;
    if (!(RING_KEYS as readonly string[]).includes(k)) back(`Not saved: choose a line for extension ${l.number}.`);
    out[l.number] = k;
  }
  const next = Object.keys(out).length ? JSON.stringify(out) : "";
  if (JSON.stringify(parseExtraRoutes(now.ringExtraRoutes)) === JSON.stringify(out)) back("Nothing changed.");
  await saveSetting("ringExtraRoutes", next, owner.userId, "Phone settings: added extensions");
  revalidatePath("/admin/phone/settings");
  back("Saved. Callers reach added extensions once Abraham chooses how.");
}

export async function undoExtraRoutesAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["ringExtraRoutes"], owner.userId, "Phone settings: added extensions");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
