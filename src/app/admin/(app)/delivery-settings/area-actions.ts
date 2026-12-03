"use server";

import { redirect } from "next/navigation";
import { msgQuery } from "@/lib/url-message";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { QUOTE_WHY, deliveryQuote, reloadDeliveryMap, savedAreas } from "@/lib/delivery-areas";

const back = (m: string) => redirect(`/admin/delivery-settings?${msgQuery(m)}#areas`);

/** Owner only: names of the delivery areas (shapes from the Google map; prices follow Abraham's rule). Audited. */
export async function saveAreasAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const areas = savedAreas((await getSettings()).deliveryAreas);
  const before = areas.map((a) => ({ id: a.id, name: a.name, priceCents: a.priceCents }));
  // audit (Dec 2, 2026): every zone off would leave no delivery price for any address; refused before anything is saved
  {
    const { parseZoneList: parse } = await import("@/lib/delivery-zone-list");
    const now = parse(String((await getSettings()).deliveryZoneList ?? ""));
    const isOff = (id: string) => (form.getAll("zone").includes(id) ? form.get(`on:${id}`) !== "on" : Boolean(now.ok && now.value.zones[id]?.off));
    if (areas.length && areas.every((a) => isOff(a.id))) return back("Not saved: at least one delivery zone must stay on, or no address gets a delivery price.");
  }
  for (const a of areas) {
    const name = String(form.get(`name:${a.id}`) ?? "").trim();
    if (name) a.name = name.slice(0, 80);
  }
  await saveSetting("deliveryAreas", JSON.stringify(areas), owner.userId);
  // New plan item 57 (Dec 2, 2026): each zone on or off and its prices; written with history (Undo on the page)
  const { ZONE_LIST_KEY, applyZoneOp, parseZoneList } = await import("@/lib/delivery-zone-list");
  const cur = parseZoneList(String((await getSettings()).deliveryZoneList ?? ""));
  let list = cur.ok ? cur.value : { zones: {}, order: [] };
  for (const a of areas) {
    if (!form.getAll("zone").includes(a.id)) continue;
    const byName = /^\s*local\s*$/i.test(a.mapName.replace(/\$\s*\d+(\.\d+)?/g, "").replace(/[^a-z\s]/gi, " ")) ? "kj" : "out";
    const group = form.get(`group:${a.id}`) === "kj" ? "kj" : "out";
    const off = form.get(`on:${a.id}`) !== "on";
    const r = applyZoneOp(list, { op: "set", id: a.id, rule: { ...(group !== byName ? { group } : {}), ...(off ? { off: true } : {}) } });
    if (r.ok) list = r.value;
  }
  // nothing set = an empty setting, exactly as today
  for (const [id, r] of Object.entries(list.zones)) if (!r.group && !r.off) delete list.zones[id];
  const value = Object.keys(list.zones).length || list.order.length ? JSON.stringify(list) : "";
  if (value !== String((await getSettings()).deliveryZoneList ?? "")) {
    const { publishNow } = await import("@/lib/setting-publish");
    await publishNow(ZONE_LIST_KEY, value, owner.userId, "Delivery zones changed (on or off, prices)");
  }
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_areas_updated", entityType: "settings", entityId: "delivery_areas", before, after: areas.map((a) => ({ id: a.id, name: a.name, priceCents: a.priceCents })) });
  revalidatePath("/admin/delivery-settings");
  return back("Saved.");
}

export async function reloadMapAction() {
  const owner = await requireOwner("/admin/delivery-settings");
  const r = await reloadDeliveryMap();
  if (r.ok) await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_map_reloaded", entityType: "settings", entityId: "delivery_areas", after: { areas: r.areas?.map((a) => a.name) } });
  revalidatePath("/admin/delivery-settings");
  return back(r.message);
}

export async function checkAddressAction(form: FormData) {
  await requireOwner("/admin/delivery-settings");
  const address = String(form.get("address") ?? "").trim();
  if (!address) return back("Type an address to check.");
  const q = await deliveryQuote(address, await getSettings());
  return back(q.ok ? `${address}: ${q.zone}, delivery $${(q.feeCents / 100).toFixed(2)}.` : `${address}: no price, because ${QUOTE_WHY[q.reason]}${"area" in q && q.area ? ` (${q.area})` : ""}.`);
}

/** "$10" / "10.00" -> cents; null if not a valid amount. */
function toCents(v: FormDataEntryValue | null): string | null {
  const t = String(v ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null;
  return String(Math.round(Number(t) * 100));
}
const isoDate = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
};

/**
 * Owner only: the three zone prices (KJ, nearby towns, anywhere else in Orange County) and the free delivery promo
 * (Abraham, Nov 17, 2026). The phone line, New booking, the payment page and the payment total all use them. Audited.
 */
export async function saveZonePricesAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const kj = toCents(form.get("kj"));
  const area = toCents(form.get("area"));
  const outside = toCents(form.get("outside"));
  if (kj === null || area === null || outside === null) return back("Enter each price as dollars, like 10 or 15.00.");
  const promoOn = form.get("promoOn") === "on";
  const start = isoDate(form.get("promoStart"));
  const end = isoDate(form.get("promoEnd"));
  if (start && end && end < start) return back("The promo end date is before its start date.");
  const s = await getSettings();
  const before = { deliveryFeeKjCents: s.deliveryFeeKjCents, deliveryFeeAreaCents: s.deliveryFeeAreaCents, deliveryFeeOutsideCents: s.deliveryFeeOutsideCents, deliveryPromoOn: s.deliveryPromoOn, deliveryPromoStart: s.deliveryPromoStart, deliveryPromoEnd: s.deliveryPromoEnd };
  const after = { deliveryFeeKjCents: kj, deliveryFeeAreaCents: area, deliveryFeeOutsideCents: outside, deliveryPromoOn: promoOn, deliveryPromoStart: start, deliveryPromoEnd: end };
  for (const [k, v] of Object.entries(after)) await saveSetting(k as keyof typeof after, v as never, owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_zone_prices_updated", entityType: "settings", entityId: "delivery_zone_prices", before, after });
  revalidatePath("/admin", "layout");
  return back(promoOn ? "Saved. The free delivery promo is on for the dates shown." : "Saved.");
}

/** Batch 2 item 7 (Nov 25, 2026): the street list used to catch misspelled Kiryas Joel streets, one per line. */
export async function saveLocalStreetsAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const list = [...new Set(String(form.get("streets") ?? "").split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 2000);
  const before = (await getSettings()).localStreets;
  await saveSetting("localStreets", list.join("\n"), owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.local_streets_updated", entityType: "settings", entityId: "local_streets", before: { count: String(before ?? "").split("\n").filter(Boolean).length }, after: { count: list.length } });
  revalidatePath("/admin/delivery-settings");
  redirect(`/admin/delivery-settings?${msgQuery(`Saved (${list.length} streets).`)}#streets`);
}

/** Address check with two backups (Abraham, Nov 27, 2026): the backups on or off, the re-check timing, the county towns. */
export async function saveAddressCheckAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  // Extra check F8 (Nov 27, 2026): a blank box keeps the saved value (it used to save 0); a number out of range is
  // refused with a message and nothing is saved. The change is now in the activity log like other settings.
  const s = (await getSettings()) as Record<string, unknown>;
  const bad: string[] = [];
  const n = (k: string, d: number, min: number, max: number) => {
    const raw = String(form.get(k) ?? "").trim();
    if (raw === "") return String(s[k] ?? d);
    const v = Math.round(Number(raw));
    if (Number.isFinite(v) && v >= min && v <= max) return String(v);
    bad.push(`${raw} (allowed ${min} to ${max})`);
    return String(s[k] ?? d);
  };
  const early = n("addressRecheckEarlyMinutes", 15, 5, 120);
  const earlyFor = n("addressRecheckEarlyForMinutes", 60, 0, 1440);
  const later = n("addressRecheckLaterMinutes", 60, 15, 1440);
  if (bad.length) redirect(`/admin/delivery-settings?${msgQuery(`Not saved: ${bad.join(", ")}. Nothing was changed.`)}#address-check`);
  const towns = [...new Set(String(form.get("zoneCountyPlaces") ?? "").split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 500).join("\n");
  await saveSetting("geoBackupCensusOn", form.get("geoBackupCensusOn") === "on", owner.userId);
  await saveSetting("geoBackupOsmOn", form.get("geoBackupOsmOn") === "on", owner.userId);
  const after = { geoBackupCensusOn: form.get("geoBackupCensusOn") === "on", geoBackupOsmOn: form.get("geoBackupOsmOn") === "on", addressRecheckEarlyMinutes: early, addressRecheckEarlyForMinutes: earlyFor, addressRecheckLaterMinutes: later, zoneCountyPlaces: towns };
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, s[k]]));
  await saveSetting("addressRecheckEarlyMinutes", early, owner.userId);
  await saveSetting("addressRecheckEarlyForMinutes", earlyFor, owner.userId);
  await saveSetting("addressRecheckLaterMinutes", later, owner.userId);
  await saveSetting("zoneCountyPlaces", towns, owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.address_check", entityType: "settings", entityId: "address_check", before, after });
  revalidatePath("/admin/delivery-settings");
  redirect(`/admin/delivery-settings?${msgQuery("Saved.")}#address-check`);
}

/**
 * Owner only: Abraham's delivery prices (Nov 27, 2026, 10:13-10:30 AM ET), one flat charge per order: bounce houses,
 * laser tag and the first paddle boat, inside and outside Kiryas Joel; the extra paddle boat amount (on/off) and the
 * "Add $5 for each extra item" amount (on/off, off by default). Every price is checked before anything is saved. Audited.
 */
export async function saveFlatDeliveryAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  await (await import("@/lib/staff-perms")).requireTick(owner, "action:prices"); // deep check A-01: the Change Prices tick
  const keys = ["deliveryBounceKjCents", "deliveryBounceOutCents", "deliveryLaserKjCents", "deliveryLaserOutCents", "deliveryPaddleKjCents", "deliveryPaddleOutCents", "deliveryExtraBoatCents", "deliveryExtraItemCents"] as const;
  const after: Record<string, string | boolean> = {};
  for (const k of keys) {
    const c = toCents(form.get(k));
    if (c === null) redirect(`/admin/delivery-settings?${msgQuery("Not saved: enter each price as dollars, like 10 or 15.00. Nothing was changed.")}#flat`);
    after[k] = c;
  }
  after.deliveryExtraBoatOn = form.get("deliveryExtraBoatOn") === "on";
  after.deliveryExtraItemOn = form.get("deliveryExtraItemOn") === "on";
  const s = (await getSettings()) as Record<string, unknown>;
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, s[k]]));
  for (const [k, v] of Object.entries(after)) await saveSetting(k as never, v as never, owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_flat_prices_updated", entityType: "settings", entityId: "delivery_flat_prices", before, after });
  revalidatePath("/admin", "layout");
  redirect(`/admin/delivery-settings?${msgQuery("Saved. New orders use these delivery prices; orders already placed keep theirs.")}#flat`);
}

const RENTAL_KEYS = ["rentalDeliveryWindow", "rentalPickupBy", "rentalSameDayReuse", "rentalPickupRules", "rentalTypeTimes"] as const;

/**
 * Item 42 (new plan, Abraham, Dec 2, 2026): Delivery settings > Rental days. Owner only; checked, logged in Activity,
 * and "Undo the Last Change" puts the last change back.
 */
export async function saveRentalDaysAction(v: { window: string; pickupBy: string; reuse: boolean; pickupRules: Record<string, string>; typeTimes: Record<string, { window?: string; pickupBy?: string }> }): Promise<{ ok: boolean; message: string }> {
  const me = await requireOwner("/admin/delivery-settings");
  const r = await import("@/lib/rental-days");
  const window = String(v.window ?? "").trim();
  const pickupBy = String(v.pickupBy ?? "").trim();
  if (window && !r.validWindow(window)) return { ok: false, message: "Delivery window: two times like 9:00 AM – 12:00 PM, or blank." };
  if (pickupBy && !r.validTime(pickupBy)) return { ok: false, message: "Pickup time: a time like 9:00 AM, or blank." };
  for (const [t, x] of Object.entries(v.typeTimes ?? {})) {
    const w = String(x?.window ?? "").trim();
    const p = String(x?.pickupBy ?? "").trim();
    if ((w && !r.validWindow(w)) || (p && !r.validTime(p))) return { ok: false, message: `${t}: times like 9:00 AM – 12:00 PM and 9:00 AM, or blank.` };
  }
  const next: Record<(typeof RENTAL_KEYS)[number], string> = {
    rentalDeliveryWindow: window,
    rentalPickupBy: pickupBy,
    rentalSameDayReuse: v.reuse === false ? "no" : "yes",
    rentalPickupRules: JSON.stringify(r.parsePickupRules(v.pickupRules ?? {})),
    rentalTypeTimes: JSON.stringify(r.parseTypeTimes(v.typeTimes ?? {})),
  };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of RENTAL_KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k, next[k] as never, me.userId ?? null, "Delivery settings: Rental days");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "delivery.rental_days_saved", entityType: "settings", entityId: "rentalDays", after: changed });
  revalidatePath("/admin", "layout");
  return { ok: true, message: Object.keys(changed).length ? "Saved the rental days." : "No changes." };
}

export async function undoRentalDaysAction(): Promise<{ ok: boolean; message: string }> {
  const me = await requireOwner("/admin/delivery-settings");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(RENTAL_KEYS as never, me.userId ?? null, "Delivery settings: Rental days");
  revalidatePath("/admin", "layout");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}

/** New plan item 57: move a zone up or down the list (the order decides which zone wins when a house is in two). */
export async function moveZoneAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const [id, dir] = String(form.get("move") ?? "").split("|");
  const { ZONE_LIST_KEY, applyZoneOp, parseZoneList, zonesForAdmin } = await import("@/lib/delivery-zone-list");
  const s = await getSettings();
  const cur = parseZoneList(String(s.deliveryZoneList ?? ""));
  const ids = zonesForAdmin(savedAreas(s.deliveryAreas), s.deliveryZoneList).map((a) => a.id);
  const r = applyZoneOp(cur.ok ? cur.value : { zones: {}, order: [] }, { op: "move", id, dir: dir === "-1" ? -1 : 1, ids });
  if (!r.ok) return back(r.error);
  const { publishNow } = await import("@/lib/setting-publish");
  await publishNow(ZONE_LIST_KEY, JSON.stringify(r.value), owner.userId, "Delivery zone moved");
  revalidatePath("/admin/delivery-settings");
  return back("Moved.");
}

/** New plan item 57: the map link, the line (meters) and the counties served outside every zone. */
export async function saveZoneMapAction(form: FormData) {
  const owner = await requireOwner("/admin/delivery-settings");
  const { checkMapUrlSetting, checkCountiesSetting, LINE_METERS, DEFAULT_COUNTIES } = await import("@/lib/delivery-zone-list");
  const url = String(form.get("mapUrl") ?? "").trim();
  const urlErr = checkMapUrlSetting(url);
  if (urlErr) return back(`Not saved: ${urlErr}`);
  const meters = Number(form.get("lineMeters"));
  if (!Number.isInteger(meters) || meters < LINE_METERS.min || meters > LINE_METERS.max) return back(`Not saved: the line is a whole number of meters from ${LINE_METERS.min} to ${LINE_METERS.max}.`);
  const picked = form.getAll("county").map(String);
  if (!picked.length) return back("Not saved: choose at least one county.");
  const countyErr = checkCountiesSetting(picked.join("\n"));
  if (countyErr) return back(`Not saved: ${countyErr}`);
  const counties = picked.length === DEFAULT_COUNTIES.length && picked.every((c) => DEFAULT_COUNTIES.includes(c)) ? "" : picked.join("\n");
  const s = await getSettings();
  const { publishNow } = await import("@/lib/setting-publish");
  if (url !== String(s.deliveryMapUrl ?? "")) {
    // audit (Dec 2, 2026): the new link's map is read first (in the publish step, for every page); if it cannot be read, nothing is saved
    try {
      await publishNow("deliveryMapUrl", url, owner.userId, "Delivery map link changed");
    } catch (e) {
      return back(`Not saved: ${e instanceof Error ? e.message : "something went wrong."}`);
    }
  }
  if (String(meters) !== String(s.zoneLineMeters ?? "10")) await publishNow("zoneLineMeters", String(meters), owner.userId, "Zone line distance changed");
  if (counties !== String(s.deliveryCounties ?? "")) await publishNow("deliveryCounties", counties, owner.userId, "Delivery counties changed");
  revalidatePath("/admin", "layout");
  return back("Saved. The next price quoted uses these.");
}

/** New plan item 57: undo the newest change to the zone list, map link, line or counties. */
export async function undoZoneAction() {
  const owner = await requireOwner("/admin/delivery-settings");
  const { configHistory } = await import("@/lib/config-versions");
  const { undoNow } = await import("@/lib/setting-publish");
  const keys = ["deliveryZoneList", "deliveryMapUrl", "zoneLineMeters", "deliveryCounties"];
  const newest = (await Promise.all(keys.map(async (k) => (await configHistory(k, 1)).filter((h) => h.status === "live").map((h) => ({ k, at: new Date(h.publishedAt ?? h.createdAt).getTime() })))))
    .flat()
    .sort((a, b) => b.at - a.at)[0];
  if (!newest) return back("Nothing to undo.");
  try {
    await undoNow(newest.k, owner.userId);
  } catch (e) {
    return back(`Not undone: ${e instanceof Error ? e.message : "something went wrong"}.`);
  }
  revalidatePath("/admin", "layout");
  // audit (Dec 2, 2026): a map link that went back was read again in the publish step
  return back(newest.k === "deliveryMapUrl" ? "The last change is undone. The zones were read again from that map." : "The last change is undone.");
}
