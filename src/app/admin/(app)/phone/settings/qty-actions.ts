"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { QTY_MAX, parseQtyAsk } from "@/lib/qty-ask";

/* New plan 9C item 22 (Abraham, Dec 2, 2026): which categories ask the quantity on the phone (phoneQtyAsk), each with
   its highest number. Owner only; in the settings history; Undo on the page. Fields: qty_<category id> (blank = off). */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "qm")}#quantity`);

export async function saveQtyAskAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const out: Record<string, number> = {};
  for (const [k, v] of form.entries()) {
    const id = /^qty_(\d+)$/.exec(k)?.[1];
    const raw = String(v ?? "").trim();
    if (!id || !raw) continue;
    const n = Number(raw);
    if (!(Number.isInteger(n) && n >= 2 && n <= QTY_MAX)) back(`Not saved: the highest number must be a whole number from 2 to ${QTY_MAX}, or blank for off.`);
    out[id] = n;
  }
  const next = Object.keys(out).length ? JSON.stringify(out) : "";
  const now = parseQtyAsk((await getSettings()).phoneQtyAsk);
  if (JSON.stringify(now) === JSON.stringify(out)) back("Nothing changed.");
  await saveSetting("phoneQtyAsk", next, owner.userId, "Phone settings: quantity question");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoQtyAskAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneQtyAsk"], owner.userId, "Phone settings: quantity question");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}

/* 9C item 22: key 9 on the categories menu for the categories without a key 1 to 7 (phoneCatsMore, off by default). */
export async function saveCatsMoreAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const on = form.get("phoneCatsMore") === "on";
  if ((await getSettings()).phoneCatsMore === on) back("Nothing changed.");
  await saveSetting("phoneCatsMore", on, owner.userId, "Phone settings: more categories");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoCatsMoreAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneCatsMore"], owner.userId, "Phone settings: more categories");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
