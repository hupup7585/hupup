"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting } from "@/lib/settings";
import { ZIP_CODES } from "@/lib/streets";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";

/* New plan 9C item 26 (Abraham, Dec 2, 2026): the most streets read after a keypad street search. Owner only; in the
   settings history; Undo on the page. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "sm")}#address-steps`);

export async function saveStreetMatchesAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const n = Number(String(form.get("phoneStreetMatchesMax") ?? "").trim());
  if (!(Number.isInteger(n) && n >= 1 && n <= 9)) back("Not saved: the most streets read must be a whole number from 1 to 9.");
  // Hotline item 26: the letters compared (2 to 8; default 4)
  const lettersRaw = String(form.get("phoneStreetLetters") ?? "4").trim() || "4";
  const letters = Number(lettersRaw);
  if (!(Number.isInteger(letters) && letters >= 2 && letters <= 8)) back("Not saved: the letters compared must be a whole number from 2 to 8.");
  const now = await getSettings();
  if (String(now.phoneStreetMatchesMax) !== String(n)) await saveSetting("phoneStreetMatchesMax", String(n), owner.userId, "Phone settings: address steps");
  if (String(now.phoneStreetLetters) !== String(letters)) await saveSetting("phoneStreetLetters", String(letters), owner.userId, "Phone settings: address steps");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoStreetMatchesAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneStreetMatchesMax", "phoneStreetLetters"], owner.userId, "Phone settings: address steps");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}

/* New plan 9C item 26: the zip menu's towns (remove, reorder; only zips with a street list). Used on the phone once the
   zip menu's words name the list. */
export async function saveZipMenuAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const list = [...new Set(String(form.get("phoneZipMenu") ?? "").split(/[\s,]+/).filter(Boolean))];
  if (!list.length) back("Not saved: add at least one zip code.");
  for (const z of list) if (!ZIP_CODES.includes(z)) back(`Not saved: ${z} has no street list on the phone yet (zip codes: ${ZIP_CODES.join(", ")}).`);
  const next = list.join("\n");
  if (String((await getSettings()).phoneZipMenu) === next) back("Nothing changed.");
  await saveSetting("phoneZipMenu", next, owner.userId, "Phone settings: zip menu");
  revalidatePath("/admin/phone/settings");
  back("Saved.");
}

export async function undoZipMenuAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneZipMenu"], owner.userId, "Phone settings: zip menu");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}

/* Hotline item 44 (Abraham, Dec 2, 2026): star at once on the house number and unit steps; off by default (question for
   Abraham: pound then waits the typing time). */
export async function saveStarNowHouseUnitAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/settings");
  const on = form.get("phoneStarNowHouseUnit") === "on";
  if ((await getSettings()).phoneStarNowHouseUnit === on) back("Nothing changed.");
  await saveSetting("phoneStarNowHouseUnit", on, owner.userId, "Phone settings: star on house number and unit");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoStarNowHouseUnitAction() {
  const owner = await requireOwner("/admin/phone/settings");
  const r = await undoLastSettingsChange(["phoneStarNowHouseUnit"], owner.userId, "Phone settings: star on house number and unit");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
