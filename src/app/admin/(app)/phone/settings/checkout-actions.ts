"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";

/* New plan 9C item 25 (Abraham, Dec 2, 2026): checkout steps the Owner can switch off. Owner only; in the settings
   history; Undo on the page. */
const KEYS = ["phoneCheckoutDirectionsOn", "phoneCheckoutBreakdownOn", "phoneAddressLookupOn", "phoneUnitRequiredOn", "phoneCheckoutSmsFirst"] as const;
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "cm")}#checkout-steps`);

export async function saveCheckoutStepsAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const now = (await getSettings()) as Record<string, unknown>;
  // the order switch is off by default (the others are on by default)
  const isOn = (k: string) => (k === "phoneCheckoutSmsFirst" ? now[k] === true || now[k] === "true" : now[k] !== false && now[k] !== "false");
  const changed = KEYS.filter((k) => isOn(k) !== (form.get(k) === "on"));
  for (const k of changed) await saveSetting(k as keyof Settings, (form.get(k) === "on") as never, owner.userId, "Phone settings: checkout steps");
  revalidatePath("/admin/phone/settings");
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoCheckoutStepsAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Phone settings: checkout steps");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
