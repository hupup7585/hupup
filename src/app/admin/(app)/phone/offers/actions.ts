"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getSettings, saveSetting, type Settings } from "@/lib/settings";
import { msgQuery } from "@/lib/url-message";
import { undoLastSettingsChange } from "@/lib/undo-settings";
import { balloonCategoryProducts } from "@/lib/balloon-admin";
import { LASER_SETS_MAX, LASER_SETS_MIN, NEAREST_MAX, NEAREST_MIN, OFFER_SWITCHES } from "@/lib/phone-offers";

/*
 * New plan 9C item 24 (Abraham, Dec 2, 2026): Phone > Offers During the Call. Owner only; every value is checked before
 * anything is saved; each save is in the settings history; Undo steps back one save.
 */
const PAGE = "/admin/phone/offers";
const KEYS = ["phoneOfferSecondDayOn", "phoneOfferLaserSetOn", "phoneOfferSecondOneOn", "phoneOfferOceanOn", "phoneOfferOceanRepeat", "phoneOfferLaserMaxSets", "phoneOfferNearestBefore", "phoneOfferNearestAfter", "phoneOfferOceanItems", "phoneOfferTakenOrder"] as const;
const back = (m: string): never => redirect(`${PAGE}?${msgQuery(m)}`);
const whole = (form: FormData, k: string, min: number, max: number, what: string) => {
  const n = Number(String(form.get(k) ?? "").trim());
  if (!(Number.isInteger(n) && n >= min && n <= max)) back(`Not saved: ${what} must be a whole number from ${min} to ${max}.`);
  return String(n);
};

export async function saveOffersAction(form: FormData) {
  const owner = await requireOwner("/admin/phone/offers");
  const sets = whole(form, "phoneOfferLaserMaxSets", LASER_SETS_MIN, LASER_SETS_MAX, "the most laser sets");
  const before = whole(form, "phoneOfferNearestBefore", NEAREST_MIN, NEAREST_MAX, "the days searched before the date");
  const after = whole(form, "phoneOfferNearestAfter", NEAREST_MIN, NEAREST_MAX, "the days searched after the date");
  const repeat = String(form.get("phoneOfferOceanRepeat") ?? "once");
  const takenRaw = form.get("phoneOfferTakenOrder");
  const taken = takenRaw == null ? null : String(takenRaw);
  if (taken !== null && taken !== "sizes" && taken !== "dates") back("Not saved: choose the order of the item taken choices.");
  if (repeat !== "once" && repeat !== "every") back("Not saved: choose how often the ocean balls offer is made.");
  // deep audit: the balloons that lead to the ocean balls offer (all checked = blank = every one, today)
  const shown = form.get("oceanItemsShown") === "1";
  const balloons = shown ? (await balloonCategoryProducts()).map((p) => p.id) : [];
  const chosen = form.getAll("phoneOfferOceanItems").map(Number).filter((n) => balloons.includes(n));
  if (shown && balloons.length && !chosen.length) back("Not saved: check at least one jumping balloon for the ocean balls offer, or switch the offer off.");
  const now = (await getSettings()) as Record<string, unknown>;
  const next: Record<string, unknown> = {
    ...Object.fromEntries(OFFER_SWITCHES.map(([k]) => [k, form.get(k) === "on"])),
    phoneOfferOceanRepeat: repeat,
    phoneOfferLaserMaxSets: sets,
    phoneOfferNearestBefore: before,
    phoneOfferNearestAfter: after,
    phoneOfferTakenOrder: taken ?? String(now.phoneOfferTakenOrder ?? "sizes"),
    phoneOfferOceanItems: !shown ? String(now.phoneOfferOceanItems ?? "") : chosen.length === balloons.length ? "" : chosen.join("\n"),
  };
  const changed = KEYS.filter((k) => String(now[k]) !== String(next[k]));
  for (const k of changed) await saveSetting(k as keyof Settings, next[k] as never, owner.userId, "Offers During the Call page");
  revalidatePath(PAGE);
  back(changed.length ? "Saved. It is live from the next call." : "Nothing changed.");
}

export async function undoOffersAction() {
  const owner = await requireOwner("/admin/phone/offers");
  const r = await undoLastSettingsChange(KEYS, owner.userId, "Offers During the Call page");
  revalidatePath(PAGE);
  back(r.restored.length ? "Undone: the last change on this page." : r.skipped.length ? "Not undone: those settings were changed again since." : "Nothing to undo yet.");
}
