"use server";

import { revalidatePath } from "next/cache";
import { msgQuery } from "@/lib/url-message";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { pageSaveTag } from "@/lib/page-undo";

/** Offers on/off switches (Owner only, audited). Its own page in the side menu (Abraham, Nov 17, 2026). */
export async function saveOffersAction(fd: FormData) {
  const owner = await requireOwner();
  const s = await getSettings();
  const after = {
    laserThirdSetHalfOn: fd.get("laserThirdSetHalfOn") === "on",
    offerThuSunOn: fd.get("offerThuSunOn") === "on",
    offerFourthSundayOn: fd.get("offerFourthSundayOn") === "on",
  };
  const before = { laserThirdSetHalfOn: s.laserThirdSetHalfOn, offerThuSunOn: s.offerThuSunOn, offerFourthSundayOn: s.offerFourthSundayOn };
  const tag = pageSaveTag("Offers page");
  for (const [k, v] of Object.entries(after)) await saveSetting(k as keyof typeof after, v, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.offers_updated", entityType: "settings", entityId: "offers", before, after });
  revalidatePath("/admin", "layout");
  redirect(`/admin/offers?${msgQuery("Offers saved. They apply to new bookings.", "ok")}`);
}

/** Chanukah and Chol Hamoed rentals (Abraham, Nov 18, 2026): switches and numbers, Owner only, audited. */
export async function saveHolidayRentalsAction(fd: FormData) {
  const owner = await requireOwner();
  const s = await getSettings();
  // Extra check F8 (Nov 27, 2026): a blank box keeps the saved value (it used to save 0); a number out of range is
  // refused with a message and nothing is saved (it used to be swapped for the default while saying "saved")
  const cur = s as Record<string, unknown>;
  const bad: string[] = [];
  const num = (k: string, min: number, max: number, d: string) => {
    const raw = String(fd.get(k) ?? "").trim();
    if (raw === "") return String(cur[k] ?? d);
    const v = Number(raw);
    if (Number.isFinite(v) && v >= min && v <= max) return String(v);
    bad.push(`${raw} (allowed ${min} to ${max})`);
    return String(cur[k] ?? d);
  };
  const timeRaw = String(fd.get("holidaySundayPickup") ?? "").trim();
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): the cut-off, a time from 00:00 to 12:00
  const cutRaw = String(fd.get("mutzeNightCutoff") ?? "").trim();
  const cut = cutRaw === "" ? String(cur.mutzeNightCutoff ?? "06:00") : cutRaw;
  const time = timeRaw === "" ? String(cur.holidaySundayPickup ?? "09:00") : timeRaw;
  // Deep check 06:00 M69 (F8 leftover): a real clock time only (00:00 to 23:59), never 25:99
  const realTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!realTime(time)) bad.push(`${timeRaw} (a time like 09:00)`);
  if (!realTime(cut) || cut > "12:00") bad.push(`${cutRaw} (a morning time like 06:00)`);
  const after = {
    holidayPerDayChanukah: fd.get("holidayPerDayChanukah") === "on",
    holidayPerDayCholHamoed: fd.get("holidayPerDayCholHamoed") === "on",
    holidayNoPromos: fd.get("holidayNoPromos") === "on",
    holidayPickupAfterShabbesMin: num("holidayPickupAfterShabbesMin", 0, 300, "60"),
    // Abraham, Nov 30, 2026, 10:29 PM ET: one Mutze Shabbes delivery time everywhere (Rabbeinu Tam + these minutes); the
    // box on this page edits that one setting (the older holidayMutzeDeliveryAfterMin is no longer used)
    staffMutzeDeliveryAfterMin: num("staffMutzeDeliveryAfterMin", 0, 360, "150"),
    holidaySundayPickup: realTime(time) ? time : "09:00",
    mutzeNightCutoff: realTime(cut) && cut <= "12:00" ? cut : "06:00",
    holidayFridayMutzeDays: num("holidayFridayMutzeDays", 1, 3, "1.5"),
    holidayMutzeAloneDays: num("holidayMutzeAloneDays", 0.5, 3, "1"),
  };
  if (bad.length) redirect(`/admin/offers?${msgQuery(`Not saved: ${bad.join(", ")}. Nothing was changed.`)}`);
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, (s as Record<string, unknown>)[k]]));
  const tag = pageSaveTag("Offers page");
  for (const [k, v] of Object.entries(after)) await saveSetting(k as keyof typeof after, v as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.holiday_rentals", entityType: "settings", entityId: "holiday_rentals", before, after });
  revalidatePath("/admin", "layout");
  redirect(`/admin/offers?${msgQuery("Chanukah and Chol Hamoed settings saved. They apply to new bookings.", "ok")}`);
}


/**
 * Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): mode and value for Chanukah, Chol Hamoed and regular weeks,
 * plus the phone's regular-weeks switch (10:40 PM), which stays off until its phone lines are approved. Owner only,
 * audited; one wrong value saves nothing.
 */
export async function saveMutzePriceAction(fd: FormData) {
  const owner = await requireOwner();
  const s = await getSettings();
  const { MUTZE_PERIODS, MUTZE_PRICE_KEY, MUTZE_PERIOD_LABEL, PHONE_MUTZE_REGULAR_WORDING_APPROVED, ruleFromForm, ruleToSetting } = await import("@/lib/mutze-price");
  const bad: string[] = [];
  const after: Record<string, string | boolean> = {};
  for (const p of MUTZE_PERIODS) {
    const r = ruleFromForm(String(fd.get(`${p}Mode`) ?? ""), String(fd.get(`${p}Value`) ?? ""));
    if ("error" in r) bad.push(`${MUTZE_PERIOD_LABEL[p]} (${r.error})`);
    else after[MUTZE_PRICE_KEY[p]] = ruleToSetting(r);
  }
  const phoneOn = fd.get("phoneMutzeRegularWeeks") === "on";
  if (phoneOn && !PHONE_MUTZE_REGULAR_WORDING_APPROVED) bad.push("Phone offers Mutze Shabbos on regular weeks (it can be turned on only after Abraham approves its phone lines)");
  if (bad.length) redirect(`/admin/offers?${msgQuery(`Not saved: ${bad.join(", ")}. Nothing was changed.`)}`);
  after.phoneMutzeRegularWeeks = phoneOn;
  const cur = s as Record<string, unknown>;
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, cur[k]]));
  const tag = pageSaveTag("Offers page");
  for (const [k, v] of Object.entries(after)) await saveSetting(k as never, v as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.mutze_price", entityType: "settings", entityId: "mutze_price", before, after });
  revalidatePath("/admin", "layout");
  redirect(`/admin/offers?${msgQuery("Mutze Shabbos price saved. It applies to new bookings.", "ok")}`);
}

/** The Offers page intro line (Abraham, Nov 26, 2026): Owner only, audited; empty = the approved line. */
export async function saveOffersIntroAction(fd: FormData) {
  const owner = await requireOwner();
  const s = await getSettings();
  const text = String(fd.get("offersIntro") ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  await saveSetting("offersIntro", text || "Turn each offer on or off here. Customers only get the offers that are on.", owner.userId, pageSaveTag("Offers page"));
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.offers_intro_updated", entityType: "settings", entityId: "offers", before: { offersIntro: s.offersIntro }, after: { offersIntro: text } });
  revalidatePath("/admin/offers");
  redirect(`/admin/offers?${msgQuery("Saved.", "ok")}`);
}

/**
 * New plan item 49 (Abraham, Dec 2, 2026, 1:34 AM ET): the numbers of the current offers. A blank box keeps the saved
 * value; one number out of range saves nothing. Owner only, logged in Activity.
 */
export async function saveOfferNumbersAction(fd: FormData) {
  const owner = await requireOwner();
  const cur = (await getSettings()) as Record<string, unknown>;
  const bad: string[] = [];
  const spec: [string, number, number, boolean, string][] = [
    ["thuSunTimes", 1, 3, false, "Thursday to Sunday times"],
    ["fourthSundayAfter", 1, 10, true, "Sundays in a row before the free one"],
    ["laserPackEvery", 2, 20, true, "Laser tag every Nth pack"],
    ["laserPackPercent", 1, 100, false, "Laser tag percent off"],
  ];
  const after: Record<string, string> = {};
  for (const [k, min, max, whole, label] of spec) {
    const raw = String(fd.get(k) ?? "").trim();
    if (raw === "") continue;
    const v = Number(raw);
    if (Number.isFinite(v) && v >= min && v <= max && (!whole || Number.isInteger(v))) after[k] = String(v);
    else bad.push(`${label}: ${raw} (allowed ${min} to ${max}${whole ? ", whole numbers" : ""})`);
  }
  if (bad.length) redirect(`/admin/offers?${msgQuery(`Not saved: ${bad.join("; ")}. Nothing was changed.`)}`);
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, cur[k]]));
  const tag = pageSaveTag("Offers page");
  for (const [k, v] of Object.entries(after)) await saveSetting(k as never, v as never, owner.userId, tag);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.offer_numbers", entityType: "settings", entityId: "offers", before, after });
  revalidatePath("/admin", "layout");
  redirect(`/admin/offers?${msgQuery("Offer numbers saved. They apply to new bookings.", "ok")}`);
}

async function saveOwnOffers(next: import("@/lib/custom-offers").CustomOffer[], ownerId: number | null, what: string, before: unknown) {
  await saveSetting("customOffers" as never, JSON.stringify(next) as never, ownerId, pageSaveTag("Offers page"));
  await db.insert(schema.auditLog).values({ userId: ownerId, action: "settings.custom_offers", entityType: "settings", entityId: "customOffers", before: before as never, after: { what, offers: next } as never });
  revalidatePath("/admin", "layout");
}

/** Add a new offer or save an edited one (item 49). Owner only, logged in Activity. */
export async function saveOwnOfferAction(fd: FormData) {
  const owner = await requireOwner();
  const { parseOffers, offerFromForm } = await import("@/lib/custom-offers");
  const list = parseOffers((await getSettings()).customOffers);
  const editId = String(fd.get("id") ?? "").trim();
  const at = editId ? list.findIndex((o) => o.id === editId) : -1;
  if (editId && at < 0) redirect(`/admin/offers?${msgQuery("That offer is no longer on the list. Nothing was changed.")}`);
  if (!editId && list.length >= 50) redirect(`/admin/offers?${msgQuery("The list holds up to 50 offers. Remove one first.")}`);
  const id = editId || `o${Date.now().toString(36)}`;
  const r = offerFromForm((k) => String(fd.get(k) ?? ""), (k) => fd.getAll(k).map(String), id);
  if ("errors" in r) redirect(`/admin/offers?${msgQuery(`Not saved: ${r.errors.join("; ")}. Nothing was changed.`)}`);
  const next = [...list];
  if (at >= 0) next[at] = r.offer;
  else next.push(r.offer);
  await saveOwnOffers(next, owner.userId, at >= 0 ? `edited ${r.offer.name}` : `added ${r.offer.name}`, { offers: list });
  redirect(`/admin/offers?${msgQuery(at >= 0 ? `${r.offer.name} saved.` : `${r.offer.name} added${r.offer.needsClaude ? " (Needs Claude to connect: it does not apply until connected)" : r.offer.on ? "" : " (off: turn it on when ready)"}.`, "ok")}`);
}

/** On/Off, combine Yes/No, move up or down (priority), or remove one offer (item 49). Owner only, logged. */
export async function ownOfferCommandAction(fd: FormData) {
  const owner = await requireOwner();
  const { parseOffers } = await import("@/lib/custom-offers");
  const list = parseOffers((await getSettings()).customOffers);
  const id = String(fd.get("id") ?? "");
  const cmd = String(fd.get("cmd") ?? "");
  const i = list.findIndex((o) => o.id === id);
  if (i < 0) redirect(`/admin/offers?${msgQuery("That offer is no longer on the list. Nothing was changed.")}`);
  const next = [...list];
  const o = { ...next[i] };
  let msg = "";
  if (cmd === "toggle") {
    o.on = !o.on;
    next[i] = o;
    msg = `${o.name} is ${o.on ? "on" : "off"}.`;
  } else if (cmd === "combine") {
    o.combine = !o.combine;
    next[i] = o;
    msg = `${o.name}: ${o.combine ? "adds on top of other discounts" : "not with other discounts"}.`;
  } else if (cmd === "up" || cmd === "down") {
    const j = cmd === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) redirect(`/admin/offers?${msgQuery("It is already at that end of the list.", "ok")}`);
    [next[i], next[j]] = [next[j], next[i]];
    msg = `${o.name} moved ${cmd}.`;
  } else if (cmd === "remove") {
    next.splice(i, 1);
    msg = `${o.name} removed. Undo the last change brings it back.`;
  } else redirect(`/admin/offers?${msgQuery("Unknown change. Nothing was changed.")}`);
  await saveOwnOffers(next, owner.userId, `${cmd} ${o.name}`, { offers: list });
  redirect(`/admin/offers?${msgQuery(msg, "ok")}`);
}

/** Undo the last change on the Offers page (rule R6). Owner only, logged in Activity. */
export async function undoOffersAction() {
  const owner = await requireOwner();
  const { OFFERS_PAGE_KEYS } = await import("@/lib/custom-offers");
  const { undoLastPageChange, UndoError } = await import("@/lib/page-undo");
  let keys: string[] = [];
  try {
    keys = await undoLastPageChange(OFFERS_PAGE_KEYS, owner.userId);
  } catch (e) {
    if (e instanceof UndoError) redirect(`/admin/offers?${msgQuery(e.message)}`);
    throw e;
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.offers_undo", entityType: "settings", entityId: "offers", before: null, after: { undone: keys } });
  revalidatePath("/admin", "layout");
  redirect(`/admin/offers?${msgQuery("The last change on this page was undone. Press again to step back one more.", "ok")}`);
}
