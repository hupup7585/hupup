"use server";

import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { defsToSave, itemTypesToSave, newTypeId, parseItemTypes, typeDefs, type TypeDef } from "@/lib/item-types";

export type TypesResult = { ok: boolean; message: string };

/** Deep check AD-11 (b): the Owner can lock Item types editing until every section reads them (default unlocked). */
export const TYPES_LOCKED = "Item types are locked in All Settings (until the phone line and prices read them). Unlock them there to make changes.";
async function typesLocked() {
  return Boolean(((await getSettings()) as unknown as Record<string, unknown>).itemTypesLocked);
}

/**
 * Owner only (Admin handoff Phase 4, Nov 27, 2026): saves Catalog > Item types. Only choices that differ from what the
 * name already gives are kept, so "worked out from the name" stays the default. Audited with before and after.
 */
export async function saveItemTypesAction(form: FormData): Promise<TypesResult> {
  const me = await requireOwner("/admin/catalog/types");
  if (await typesLocked()) return { ok: false, message: TYPES_LOCKED };
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
  const prods = await db.select({ id: schema.products.id, name: schema.products.name, categoryId: schema.products.categoryId }).from(schema.products);
  const pick = (prefix: string) => Object.fromEntries([...form.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), String(v)]));
  const before = parseItemTypes((await getSettings() as { itemTypes?: unknown }).itemTypes);
  const next: ReturnType<typeof itemTypesToSave> = { ...itemTypesToSave(cats, prods, pick("cat:"), pick("prod:"), typeDefs(before)), ...(before.defs ? { defs: before.defs } : {}) };
  await saveSetting("itemTypes", JSON.stringify(next), me.userId ?? null);
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.item_types_saved", entityType: "settings", entityId: "itemTypes", before, after: next });
  const { revalidatePath } = await import("next/cache");
  revalidatePath("/admin/catalog/types");
  revalidatePath("/admin/pos");
  const n = Object.keys(next.categories).length + Object.keys(next.products).length;
  return { ok: true, message: n ? `Saved. ${n} type${n === 1 ? " is" : "s are"} set by hand; everything else is worked out from the name.` : "Saved. Every type is worked out from the name." };
}

/**
 * Item 40 (new plan, Abraham, Dec 2, 2026): save the Item types list (add, edit, turn off, reorder) in one go. Owner
 * only; logged in Activity with before and after; "Undo the last change" puts the list back. Categories keep their
 * picks; a category whose type is turned off keeps it (and still works) until the Owner picks another.
 */
export async function saveTypeListAction(list: Partial<TypeDef>[], addName = ""): Promise<TypesResult> {
  const me = await requireOwner("/admin/catalog/types");
  if (await typesLocked()) return { ok: false, message: TYPES_LOCKED };
  if (!Array.isArray(list) || list.length > 100) return { ok: false, message: "The list could not be read. Reload the page." };
  const before = parseItemTypes((await getSettings() as { itemTypes?: unknown }).itemTypes);
  const rows = [...list];
  const name = String(addName ?? "").trim();
  if (name) {
    if (name.length > 60) return { ok: false, message: "A type name has up to 60 characters." };
    if (rows.some((r) => String(r.name ?? "").trim().toLowerCase() === name.toLowerCase())) return { ok: false, message: "A type with this name is already in the list." };
    rows.push({ id: newTypeId(name, rows.map((r) => String(r.id))), name, worksLike: "other", spokenOne: "", spokenMany: "", clip: "", addOns: [], offers: false, on: true });
  }
  for (const r of rows) if (!String(r.name ?? "").trim()) return { ok: false, message: "Every type needs a name." };
  const defs = defsToSave(rows);
  const next = { ...before, defs };
  await saveSetting("itemTypes", JSON.stringify(next), me.userId ?? null, "Catalog > Item types: the list");
  await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.item_type_list_saved", entityType: "settings", entityId: "itemTypes", before: { defs: typeDefs(before) }, after: { defs } });
  const { revalidatePath } = await import("next/cache");
  revalidatePath("/admin/catalog/types");
  return { ok: true, message: name ? `Added "${name}". It works like Other until you choose what it works like.` : "Saved the Item types list." };
}

/** Undo the last change on this page (rule R6): the list and the category picks go back to before the last save. */
export async function undoItemTypesAction(): Promise<TypesResult> {
  const me = await requireOwner("/admin/catalog/types");
  if (await typesLocked()) return { ok: false, message: TYPES_LOCKED };
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(["itemTypes"], me.userId ?? null, "Catalog > Item types");
  const { revalidatePath } = await import("next/cache");
  revalidatePath("/admin/catalog/types");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}

const WINDOW_KEYS = ["phoneBookAheadMonths", "phoneBookAheadDays", "phoneBookEarliestDays", "phoneBookWindowByCategory"] as const;

/**
 * Item 43 (new plan, Abraham, Dec 2, 2026): the phone booking window (general and per category). Owner only; every
 * change is logged; blank per-category numbers use the general ones. The phone reads it once the Phone Line connects it.
 */
export async function saveBookingWindowAction(values: { months: string; days: string; earliest: string; byCategory: Record<string, { months?: string; days?: string; earliest?: string }> }): Promise<TypesResult> {
  const me = await requireOwner("/admin/catalog/types");
  const { cleanRule, parseWindowByCategory } = await import("@/lib/phone-booking-window");
  const t = (v: unknown) => String(v ?? "").trim();
  const months = t(values.months);
  const days = t(values.days);
  const earliest = t(values.earliest);
  if (!/^\d{1,2}$/.test(months) || Number(months) < 1 || Number(months) > 24) return { ok: false, message: "Months ahead: a whole number from 1 to 24." };
  if (days && (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 730)) return { ok: false, message: "Days ahead: blank, or a whole number from 1 to 730." };
  if (!/^\d{1,2}$/.test(earliest) || Number(earliest) > 60) return { ok: false, message: "Earliest day: a whole number of days from 0 to 60." };
  const by: Record<string, unknown> = {};
  for (const [id, r] of Object.entries(values.byCategory ?? {})) {
    const raw = { months: t(r?.months), days: t(r?.days), earliest: t(r?.earliest) };
    const c = cleanRule(raw);
    const typed = Object.values(raw).filter(Boolean).length;
    if (typed !== Object.keys(c).length) return { ok: false, message: "A category's numbers: months 1 to 24, days 1 to 730, earliest 0 to 60, or blank." };
    if (Object.keys(c).length) by[id] = c;
  }
  // the earliest day must come before the last day, or the phone could book no day at all (checked from February,
  // the shortest month, so it holds all year)
  {
    const { phoneWindow } = await import("@/lib/phone-booking-window");
    const st = { phoneBookAheadMonths: months, phoneBookAheadDays: days, phoneBookEarliestDays: earliest, phoneBookWindowByCategory: by };
    for (const cat of [null, ...Object.keys(by).map(Number)]) {
      const w = phoneWindow("2027-02-01", st, cat);
      if (w.first > w.last) return { ok: false, message: cat === null ? "The earliest day is after the last day the phone books. Make the earliest day smaller or book further ahead." : "For a category, the earliest day is after the last day the phone books. Make its earliest day smaller or book further ahead." };
    }
  }
  const next: Record<(typeof WINDOW_KEYS)[number], string> = { phoneBookAheadMonths: months, phoneBookAheadDays: days, phoneBookEarliestDays: earliest, phoneBookWindowByCategory: JSON.stringify(parseWindowByCategory(by)) };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of WINDOW_KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k, next[k] as never, me.userId ?? null, "Catalog > Item types: phone booking window");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "catalog.phone_booking_window_saved", entityType: "settings", entityId: "phoneBookWindow", after: changed });
  const { revalidatePath } = await import("next/cache");
  revalidatePath("/admin/catalog/types");
  return { ok: true, message: Object.keys(changed).length ? "Saved the phone booking window." : "No changes." };
}

/** Undo the last change to the phone booking window (rule R6). */
export async function undoBookingWindowAction(): Promise<TypesResult> {
  const me = await requireOwner("/admin/catalog/types");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(WINDOW_KEYS as never, me.userId ?? null, "Catalog > Item types: phone booking window");
  const { revalidatePath } = await import("next/cache");
  revalidatePath("/admin/catalog/types");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
