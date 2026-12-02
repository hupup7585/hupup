"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { saveSetting } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";

/* New plan 9C item 26 (Abraham, Dec 2, 2026): the most streets read after a keypad street search. Owner only; in the
   settings history; Undo on the page. */
const back = (m: string): never => redirect(`/admin/phone/settings?${msgQuery(m, "sm")}#address-steps`);

export async function saveStreetMatchesAction(form: FormData) {
  const owner = await requireOwner();
  const n = Number(String(form.get("phoneStreetMatchesMax") ?? "").trim());
  if (!(Number.isInteger(n) && n >= 1 && n <= 9)) back("Not saved: the most streets read must be a whole number from 1 to 9.");
  await saveSetting("phoneStreetMatchesMax", String(n), owner.userId, "Phone settings: address steps");
  revalidatePath("/admin/phone/settings");
  back("Saved. It is live from the next call.");
}

export async function undoStreetMatchesAction() {
  const owner = await requireOwner();
  const r = await undoLastSettingsChange(["phoneStreetMatchesMax"], owner.userId, "Phone settings: address steps");
  revalidatePath("/admin/phone/settings");
  back(r.restored.length ? "Undone: the last change." : r.skipped.length ? "Not undone: it was changed again since." : "Nothing to undo yet.");
}
