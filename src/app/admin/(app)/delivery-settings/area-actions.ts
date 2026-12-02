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
  const owner = await requireOwner();
  const areas = savedAreas((await getSettings()).deliveryAreas);
  const before = areas.map((a) => ({ id: a.id, name: a.name, priceCents: a.priceCents }));
  for (const a of areas) {
    const name = String(form.get(`name:${a.id}`) ?? "").trim();
    if (name) a.name = name.slice(0, 80);
  }
  await saveSetting("deliveryAreas", JSON.stringify(areas), owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_areas_updated", entityType: "settings", entityId: "delivery_areas", before, after: areas.map((a) => ({ id: a.id, name: a.name, priceCents: a.priceCents })) });
  revalidatePath("/admin/delivery-settings");
  return back("Saved.");
}

export async function reloadMapAction() {
  const owner = await requireOwner();
  const r = await reloadDeliveryMap();
  if (r.ok) await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.delivery_map_reloaded", entityType: "settings", entityId: "delivery_areas", after: { areas: r.areas?.map((a) => a.name) } });
  revalidatePath("/admin/delivery-settings");
  return back(r.message);
}

export async function checkAddressAction(form: FormData) {
  await requireOwner();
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
  const owner = await requireOwner();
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
  const owner = await requireOwner();
  const list = [...new Set(String(form.get("streets") ?? "").split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 2000);
  const before = (await getSettings()).localStreets;
  await saveSetting("localStreets", list.join("\n"), owner.userId);
  await db.insert(schema.auditLog).values({ userId: owner.userId, action: "settings.local_streets_updated", entityType: "settings", entityId: "local_streets", before: { count: String(before ?? "").split("\n").filter(Boolean).length }, after: { count: list.length } });
  revalidatePath("/admin/delivery-settings");
  redirect(`/admin/delivery-settings?${msgQuery(`Saved (${list.length} streets).`)}#streets`);
}

/** Address check with two backups (Abraham, Nov 27, 2026): the backups on or off, the re-check timing, the county towns. */
export async function saveAddressCheckAction(form: FormData) {
  const owner = await requireOwner();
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
  const owner = await requireOwner();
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
  const me = await requireOwner();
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
  const me = await requireOwner();
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(RENTAL_KEYS as never, me.userId ?? null, "Delivery settings: Rental days");
  revalidatePath("/admin", "layout");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
