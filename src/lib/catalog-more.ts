import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { csvCell } from "@/lib/csv-cell";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, catalog, group A). More Item Tools, each behind its own switch (all
 * Off = Catalog and the website exactly as today). No new table: everything is kept in staff_entries.
 * - A191 parent categories (catParentsOn): kind "cat_parent", one open row per category { categoryId, parentId }
 * - A194 collections (catCollectionsOn): kind "cat_collection" { name, productIds }; removed = status "removed"
 * - per item, kind "cat_item", one open row per item { productId, ... }:
 *   A215 giftCard (catGiftCardOn, a record only: selling and using gift cards waits for Abraham),
 *   A218 video (catVideoOn), A220 cropX / cropY / zoom (catPhotoCropOn: a focus point and zoom per photo; the photo file
 *   is never changed, because the existing upload replaces the live website photo at once), A224 badge (catBadgesOn),
 *   A238 staffOnly (catStaffOnlyOn: left out of the website's item lists while the switch is On)
 * - A236 the item list as a spreadsheet file (catExportOn), logged as a download
 * Website display of parents, collections, badges, videos and the focus point is the Website section's job: it reads
 * them through websiteCatalogExtras(). Nothing here is sent to anyone; nothing is deleted.
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const catParentsOn = (st: St) => on(st, "catParentsOn");
export const catCollectionsOn = (st: St) => on(st, "catCollectionsOn");
export const catGiftCardOn = (st: St) => on(st, "catGiftCardOn");
export const catVideoOn = (st: St) => on(st, "catVideoOn");
export const catPhotoCropOn = (st: St) => on(st, "catPhotoCropOn");
export const catBadgesOn = (st: St) => on(st, "catBadgesOn");
export const catExportOn = (st: St) => on(st, "catExportOn");
export const catStaffOnlyOn = (st: St) => on(st, "catStaffOnlyOn");
/** Any of the per-item marks (the More Item Details form). */
export const itemMarksOn = (st: St) => [catGiftCardOn, catVideoOn, catPhotoCropOn, catBadgesOn, catStaffOnlyOn].some((f) => f(st));
export const anyCatalogMoreOn = (st: St) => itemMarksOn(st) || catParentsOn(st) || catCollectionsOn(st) || catExportOn(st);

export class CatalogMoreError extends Error {}
type Who = { userId: number | null; role: string };
const ownerOnly = (w: Who) => {
  if (w.role !== "owner") throw new CatalogMoreError("Only the Owner can change Catalog items.");
};
const plain = (v: unknown, max: number) => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  if (t.length > max) throw new CatalogMoreError(`Up to ${max} letters.`);
  if (/[<>]/.test(t)) throw new CatalogMoreError("Plain words only (no < or >).");
  return t;
};
const audit = (who: Who, action: string, entityType: string, id: number, before: unknown, after: unknown) =>
  db.insert(schema.auditLog).values({ userId: who.userId, action, entityType, entityId: String(id), before: before as never, after: after as never });
const openOf = (kind: string) => and(eq(schema.staffEntries.kind, kind), eq(schema.staffEntries.status, "open"));

/* ------------------------------------------------------------------ per-item marks */
export type ItemMarks = { productId: number; giftCard: boolean; video: string; cropX: number; cropY: number; zoom: number; badge: string; staffOnly: boolean };
export const NO_MARKS = (productId: number): ItemMarks => ({ productId, giftCard: false, video: "", cropX: 50, cropY: 50, zoom: 100, badge: "", staffOnly: false });
const toMarks = (d: Record<string, unknown>): ItemMarks => ({ ...NO_MARKS(Number(d.productId)), ...(d as Partial<ItemMarks>) });

export async function marksFor(ids: number[]): Promise<Map<number, ItemMarks>> {
  if (!ids.length) return new Map();
  const rows = await db.select().from(schema.staffEntries).where(and(openOf("cat_item"), inArray(sql`(${schema.staffEntries.data}->>'productId')::int`, ids)));
  return new Map(rows.map((r) => [Number(r.data.productId), toMarks(r.data)]));
}

/** The suggested badges (the Owner may type his own words instead). */
export const BADGE_SUGGESTIONS = ["New", "Popular"] as const;

/**
 * Saves the marks whose switch is On; a mark whose switch is Off keeps what it had. Owner only.
 * record: staff_entries "cat_item" and auditLog "catalog.item_marks" with before and after.
 */
export async function saveMarks(productId: number, form: Record<string, string>, st: St, who: Who): Promise<ItemMarks> {
  ownerOnly(who);
  const [p] = await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p) throw new CatalogMoreError("Item not found.");
  const [row] = await db.select().from(schema.staffEntries).where(and(openOf("cat_item"), sql`(${schema.staffEntries.data}->>'productId')::int = ${productId}`)).limit(1);
  const before = row ? toMarks(row.data) : NO_MARKS(productId);
  const next: ItemMarks = { ...before };
  if (catGiftCardOn(st)) next.giftCard = form.giftCard === "1";
  if (catStaffOnlyOn(st)) next.staffOnly = form.staffOnly === "1";
  if (catBadgesOn(st)) next.badge = plain(form.badge, 20);
  if (catVideoOn(st)) {
    const v = plain(form.video, 300);
    if (v && !/^https:\/\/[^\s]+$/.test(v)) throw new CatalogMoreError("The video link must start with https://");
    next.video = v;
  }
  if (catPhotoCropOn(st)) {
    const n = (v: string | undefined, lo: number, hi: number, label: string, dflt: number) => {
      const t = String(v ?? "").trim();
      if (!t) return dflt;
      if (!/^\d{1,3}$/.test(t) || Number(t) < lo || Number(t) > hi) throw new CatalogMoreError(`${label}: a whole number from ${lo} to ${hi}.`);
      return Number(t);
    };
    next.cropX = n(form.cropX, 0, 100, "Across", 50);
    next.cropY = n(form.cropY, 0, 100, "Down", 50);
    next.zoom = n(form.zoom, 100, 300, "Zoom", 100);
  }
  if (JSON.stringify(next) === JSON.stringify(before)) return next;
  if (row) await db.update(schema.staffEntries).set({ data: next }).where(eq(schema.staffEntries.id, row.id));
  else await db.insert(schema.staffEntries).values({ kind: "cat_item", userId: who.userId, data: next } as typeof schema.staffEntries.$inferInsert);
  await audit(who, "catalog.item_marks", "product", productId, before, next);
  return next;
}

/** A238: the items marked Staff Only, while the switch is On (Off = an empty list, so the website is as today). */
export async function staffOnlyIds(st: St): Promise<Set<number>> {
  if (!catStaffOnlyOn(st)) return new Set();
  const rows = await db.select({ data: schema.staffEntries.data }).from(schema.staffEntries).where(and(openOf("cat_item"), sql`(${schema.staffEntries.data}->>'staffOnly') = 'true'`));
  return new Set(rows.map((r) => Number(r.data.productId)).filter((n) => Number.isInteger(n) && n > 0));
}
/** For the website's lists: reads the settings itself; any failure hides nothing (the website keeps working as today). */
export async function hiddenFromWebsite(): Promise<Set<number>> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return await staffOnlyIds((await getSettings()) as unknown as Record<string, unknown>);
  } catch {
    return new Set();
  }
}

/* ------------------------------------------------------------------ A191 parent categories */
export async function categoryParents(): Promise<Map<number, number>> {
  const rows = await db.select({ data: schema.staffEntries.data }).from(schema.staffEntries).where(openOf("cat_parent"));
  return new Map(rows.map((r) => [Number(r.data.categoryId), Number(r.data.parentId)]));
}

/** Two levels only: a parent never has a parent itself, and a category that is a parent cannot get one. Owner only.
 *  record: staff_entries "cat_parent" and auditLog "catalog.category_parent". */
export async function setParent(categoryId: number, parentId: number | null, who: Who): Promise<boolean> {
  ownerOnly(who);
  if (parentId === categoryId) throw new CatalogMoreError("A category cannot be its own parent.");
  const ids = [categoryId, ...(parentId ? [parentId] : [])];
  const found = await db.select({ id: schema.categories.id }).from(schema.categories).where(inArray(schema.categories.id, ids));
  if (found.length !== ids.length) throw new CatalogMoreError("Category not found.");
  const parents = await categoryParents();
  if (parentId && parents.has(parentId)) throw new CatalogMoreError("That category is itself under a parent. Choose a main category.");
  if (parentId && [...parents.values()].includes(categoryId)) throw new CatalogMoreError("This category has sub-categories, so it stays a main category.");
  const before = parents.get(categoryId) ?? null;
  if (before === parentId) return false;
  await db.update(schema.staffEntries).set({ status: "replaced" }).where(and(openOf("cat_parent"), sql`(${schema.staffEntries.data}->>'categoryId')::int = ${categoryId}`));
  if (parentId) await db.insert(schema.staffEntries).values({ kind: "cat_parent", userId: who.userId, data: { categoryId, parentId } } as typeof schema.staffEntries.$inferInsert);
  await audit(who, "catalog.category_parent", "category", categoryId, { parentId: before }, { parentId });
  return true;
}

/** Categories grouped: each main category with its sub-categories, in the categories' own order. */
export function groupCategories<C extends { id: number }>(cats: C[], parents: Map<number, number>): { main: C; subs: C[] }[] {
  const known = new Set(cats.map((c) => c.id));
  const isSub = (c: C) => parents.has(c.id) && known.has(parents.get(c.id)!);
  return cats.filter((c) => !isSub(c)).map((main) => ({ main, subs: cats.filter((c) => isSub(c) && parents.get(c.id) === main.id) }));
}

/* ------------------------------------------------------------------ A194 collections */
export type Collection = { id: number; name: string; productIds: number[] };
export async function listCollections(): Promise<Collection[]> {
  const rows = await db.select().from(schema.staffEntries).where(openOf("cat_collection")).orderBy(schema.staffEntries.id);
  return rows.map((r) => ({ id: r.id, name: String(r.data.name ?? ""), productIds: ((r.data.productIds as number[]) ?? []).map(Number) }));
}
/** Makes (id null) or changes a collection. Owner only. record: staff_entries "cat_collection" and auditLog "catalog.collection". */
export async function saveCollection(id: number | null, nameRaw: unknown, productIds: number[], who: Who): Promise<number> {
  ownerOnly(who);
  const name = plain(nameRaw, 60);
  if (!name) throw new CatalogMoreError("Give the collection a name.");
  const ids = [...new Set(productIds)].filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
  const real = ids.length ? (await db.select({ id: schema.products.id }).from(schema.products).where(and(inArray(schema.products.id, ids), isNull(schema.products.trashedAt)))).map((r) => r.id) : [];
  const keep = ids.filter((i) => real.includes(i));
  const all = await listCollections();
  if (all.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) throw new CatalogMoreError("There is already a collection with that name.");
  const data = { name, productIds: keep };
  if (id) {
    const cur = all.find((c) => c.id === id);
    if (!cur) throw new CatalogMoreError("Collection not found.");
    await db.update(schema.staffEntries).set({ data }).where(eq(schema.staffEntries.id, id));
    await audit(who, "catalog.collection", "collection", id, { name: cur.name, productIds: cur.productIds }, data);
    return id;
  }
  const [row] = await db.insert(schema.staffEntries).values({ kind: "cat_collection", userId: who.userId, data } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  await audit(who, "catalog.collection", "collection", row.id, null, data);
  return row.id;
}
/** Removed from the list, kept in the history. record: auditLog "catalog.collection_removed". */
export async function removeCollection(id: number, who: Who): Promise<void> {
  ownerOnly(who);
  const cur = (await listCollections()).find((c) => c.id === id);
  if (!cur) throw new CatalogMoreError("Collection not found.");
  await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, id));
  await audit(who, "catalog.collection_removed", "collection", id, { name: cur.name, productIds: cur.productIds }, null);
}

/* ------------------------------------------------------------------ for the website (later) */
/**
 * What the Website section may read later: category parents, collections (turned-on, website items only), and each
 * item's badge, video and photo focus point. Each part is empty while its switch is Off; Staff Only items are left out.
 */
export async function websiteCatalogExtras(st: St) {
  const hidden = await staffOnlyIds(st);
  const marks = itemMarksOn(st)
    ? [...(await db.select({ data: schema.staffEntries.data }).from(schema.staffEntries).where(openOf("cat_item")))].map((r) => toMarks(r.data)).filter((m) => !hidden.has(m.productId))
    : [];
  const live = new Set((await db.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.active, true), isNull(schema.products.trashedAt)))).map((r) => r.id));
  return {
    parents: catParentsOn(st) ? Object.fromEntries(await categoryParents()) : {},
    collections: catCollectionsOn(st) ? (await listCollections()).map((c) => ({ name: c.name, productIds: c.productIds.filter((i) => live.has(i) && !hidden.has(i)) })) : [],
    items: Object.fromEntries(
      marks.filter((m) => live.has(m.productId)).map((m) => [m.productId, {
        ...(catBadgesOn(st) && m.badge ? { badge: m.badge } : {}),
        ...(catVideoOn(st) && m.video ? { video: m.video } : {}),
        ...(catPhotoCropOn(st) ? { focus: { x: m.cropX, y: m.cropY, zoom: m.zoom } } : {}),
      }]),
    ),
  };
}

/* ------------------------------------------------------------------ A236 the item list as a spreadsheet file */
export const EXPORT_HEADER = ["Item Number", "Name", "Category", "Price", "Quantity", "On", "Photo Link"];
export async function inventoryRows(siteOrigin = ""): Promise<string[][]> {
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.name, price: schema.products.priceCents, qty: schema.products.quantity, active: schema.products.active, img: schema.products.imageUrl, cat: schema.categories.name })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(isNull(schema.products.trashedAt))
    .orderBy(schema.categories.sortOrder, schema.products.sortOrder, schema.products.id);
  const link = (u: string | null) => (!u ? "" : u.startsWith("/") ? `${siteOrigin}${u}` : u);
  return rows.map((r) => [String(r.id), r.name, r.cat ?? "", (r.price / 100).toFixed(2), String(r.qty), r.active ? "Yes" : "No", link(r.img)]);
}
export async function inventoryCsv(siteOrigin = ""): Promise<string> {
  return "﻿" + [EXPORT_HEADER, ...(await inventoryRows(siteOrigin))].map((r) => r.map(csvCell).join(",")).join("\n");
}
