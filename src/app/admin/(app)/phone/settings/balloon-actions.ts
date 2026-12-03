"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { balloonSlots } from "@/lib/ivr/balloon-menu";
import { balloonCategoryProducts } from "@/lib/balloon-admin";

/*
 * New plan 9C item 22 and Hotline item 47 (Abraham, Dec 2, 2026): the order of the jumping balloons on the phone and
 * which are read: the 12 recorded ones and every balloon added in Catalog. Owner only; saved in the settings history;
 * Undo on the page. No new wording: the recorded ones keep their recorded lines at keys 1 to 12.
 */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "bm")}#balloons`);

export async function saveBalloonListAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const now = (await getSettings()) as Record<string, unknown>;
  const slots = balloonSlots(now, await balloonCategoryProducts());
  const n = slots.length;
  const rows: { id: string; pos: number }[] = [];
  for (const x of slots) {
    const raw = String(form.get(`pos-${x.id}`) ?? "").trim();
    const pos = raw ? Number(raw) : Number(x.key);
    if (!(Number.isInteger(pos) && pos >= 1 && pos <= n)) back(`Not saved: each place must be a whole number from 1 to ${n}.`);
    rows.push({ id: x.id, pos });
  }
  if (new Set(rows.map((r) => r.pos)).size !== rows.length) back(`Not saved: two balloons have the same place. Give each balloon its own place from 1 to ${n}.`);
  const order = [...rows].sort((a, b) => a.pos - b.pos).map((r) => r.id);
  const off = slots.filter((x) => form.get(`on-${x.id}`) !== "on").map((x) => x.id);
  const defaultOrder = balloonSlots({}, await balloonCategoryProducts()).map((x) => x.id); // today: the 12 as recorded, then Catalog order
  const same = !off.length && order.every((id, i) => id === defaultOrder[i]);
  await saveSetting("phoneBalloonList", same ? "" : JSON.stringify({ order, off }), owner.userId, "Phone settings: jumping balloons on the phone");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoBalloonListAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneBalloonList"], owner.userId, "Phone settings: jumping balloons");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change to the balloon list." : r.skipped.length ? "Not undone: the list was changed again since." : "Nothing to undo yet.");
}
