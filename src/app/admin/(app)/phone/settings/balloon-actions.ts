"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { BALLOON_MENU } from "@/lib/ivr/balloon-menu";

/*
 * New plan 9C item 22 (Abraham, Dec 2, 2026): the order of the 12 recorded jumping balloons on the phone and which are
 * read. Owner only; saved in the settings history; Undo on the page. No new wording: every balloon keeps its recorded
 * name, item number and "press N." lines.
 */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "bm")}#balloons`);

export async function saveBalloonListAction(form: FormData) {
  const owner = await requireOwner();
  const rows: { number: string; pos: number }[] = [];
  for (const [i, b] of BALLOON_MENU.entries()) {
    const raw = String(form.get(`pos-${b.number}`) ?? "").trim();
    const pos = raw ? Number(raw) : i + 1;
    if (!(Number.isInteger(pos) && pos >= 1 && pos <= BALLOON_MENU.length)) back(`Not saved: each place must be a whole number from 1 to ${BALLOON_MENU.length}.`);
    rows.push({ number: b.number, pos });
  }
  if (new Set(rows.map((r) => r.pos)).size !== rows.length) back("Not saved: two balloons have the same place. Give each balloon its own place from 1 to 12.");
  const order = [...rows].sort((a, b) => a.pos - b.pos).map((r) => r.number);
  const off = BALLOON_MENU.filter((b) => form.get(`on-${b.number}`) !== "on").map((b) => b.number);
  const asRecorded = order.every((n, i) => n === BALLOON_MENU[i].number) && !off.length;
  await saveSetting("phoneBalloonList", asRecorded ? "" : JSON.stringify({ order, off }), owner.userId, "Phone settings: jumping balloons on the phone");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoBalloonListAction() {
  const owner = await requireOwner();
  const r = await undoLastSettingsChange(["phoneBalloonList"], owner.userId, "Phone settings: jumping balloons");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change to the balloon list." : r.skipped.length ? "Not undone: the list was changed again since." : "Nothing to undo yet.");
}
