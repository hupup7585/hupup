import { eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, items). The Item Tools page (Owner), each part behind
 * its own switch (all Off = Catalog exactly as today). Items made here (copies, imports) always start turned off in
 * Catalog, so nothing reaches the website or the phone line until the Owner turns them on there.
 * - itemExtrasOn: A195 tags, A198 own fields (itemFieldList), A216 sale item flag (recorded only; booking is unchanged,
 *   a question for Abraham), A222 a staff-only photo link (used on the pull sheet), CR-4-6 weight, youngest age, setup
 *   steps, inside notes, CR-5.4-1 inspection checklist
 * - itemDuplicateOn A234, itemImportOn A232 (pasted spreadsheet rows), itemBulkOn A233 (category, turn off, add a tag;
 *   never prices and never turning items on), itemTotalsOn A771 (totals under the list)
 * - A223 pictures on documents: the pull sheet has pullSheetImageSize; quotes and invoices stay as today (customer-facing
 *   documents; a question for Abraham).
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const itemExtrasOn = (st: St) => on(st, "itemExtrasOn");
export const itemDuplicateOn = (st: St) => on(st, "itemDuplicateOn");
export const itemImportOn = (st: St) => on(st, "itemImportOn");
export const itemBulkOn = (st: St) => on(st, "itemBulkOn");
export const itemTotalsOn = (st: St) => on(st, "itemTotalsOn");
export const anyItemToolsOn = (st: St) => [itemExtrasOn, itemDuplicateOn, itemImportOn, itemBulkOn, itemTotalsOn].some((f) => f(st));

export class ItemToolError extends Error {}
type Who = { userId: number | null; role: string };
const ownerOnly = (w: Who) => {
  if (w.role !== "owner") throw new ItemToolError("Only the Owner can change Catalog items.");
};
const plain = (v: unknown, max: number) => {
  const t = String(v ?? "").trim().slice(0, max);
  if (/[<>]/.test(t)) throw new ItemToolError("Plain words only (no < or >).");
  return t;
};

export type Extras = typeof schema.itemExtras.$inferSelect;
export const fieldNames = (st: St) => [...new Set(String(st?.itemFieldList ?? "").split(/\r?\n/).map((s) => s.trim().slice(0, 40)).filter((s) => s && !/[<>]/.test(s)))].slice(0, 15);

export async function extrasFor(ids: number[]): Promise<Map<number, Extras>> {
  if (!ids.length) return new Map();
  return new Map((await db.select().from(schema.itemExtras).where(inArray(schema.itemExtras.productId, ids))).map((e) => [e.productId, e]));
}

/** record: auditLog "catalog.item_extras" with before and after. */
export async function saveExtras(productId: number, form: Record<string, string>, st: St, who: Who): Promise<void> {
  ownerOnly(who);
  const [p] = await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p) throw new ItemToolError("Item not found.");
  const before = (await extrasFor([productId])).get(productId) ?? null;
  const num = (v: string | undefined, max: number, label: string) => {
    const t = String(v ?? "").trim();
    if (!t) return null;
    if (!/^\d{1,4}$/.test(t) || Number(t) > max) throw new ItemToolError(`${label}: a whole number up to ${max}.`);
    return Number(t);
  };
  const photo = plain(form.staffPhotoUrl, 500);
  if (photo && !/^https:\/\/[^\s]+$/.test(photo)) throw new ItemToolError("The staff photo link must start with https://");
  const custom: Record<string, string> = {};
  for (const f of fieldNames(st)) {
    const v = plain(form[`field:${f}`], 200);
    if (v) custom[f] = v;
  }
  const row = {
    productId,
    tags: [...new Set(plain(form.tags, 400).split(",").map((t) => t.trim().slice(0, 30)).filter(Boolean))].slice(0, 15),
    custom,
    salesOnly: form.salesOnly === "1",
    staffPhotoUrl: photo || null,
    weightLbs: num(form.weightLbs, 5000, "Weight"),
    minAge: num(form.minAge, 99, "Youngest age"),
    setupSteps: plain(form.setupSteps, 2000) || null,
    insideNotes: plain(form.insideNotes, 2000) || null,
    inspection: plain(form.inspection, 2000) || null,
    updatedAt: new Date(),
  };
  await db.insert(schema.itemExtras).values(row).onConflictDoUpdate({ target: schema.itemExtras.productId, set: row });
  const { updatedAt: _u, ...after } = row;
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "catalog.item_extras", entityType: "product", entityId: String(productId), before: before ? { ...before, updatedAt: undefined } : null, after });
}

/** CR-5.4-1: the inspection checklist as lines. */
export const inspectionLines = (e: Pick<Extras, "inspection"> | null | undefined) => String(e?.inspection ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

/** A234: a copy of the item (and its extras), turned off, named "... (Copy)". record: auditLog "catalog.item_copy". */
export async function duplicateItem(productId: number, who: Who): Promise<number> {
  ownerOnly(who);
  const [p] = await db.select().from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p) throw new ItemToolError("Item not found.");
  const { id: _id, createdAt: _c, ...rest } = p;
  const [copy] = await db.insert(schema.products).values({ ...rest, name: `${p.name} (Copy)`.slice(0, 120), active: false, trashedAt: null }).returning({ id: schema.products.id });
  const ex = (await extrasFor([productId])).get(productId);
  if (ex) await db.insert(schema.itemExtras).values({ ...ex, productId: copy.id, updatedAt: new Date() });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "catalog.item_copy", entityType: "product", entityId: String(copy.id), after: { from: productId, name: `${p.name} (Copy)`, active: false } });
  return copy.id;
}

/** A232: rows pasted from a spreadsheet: Name, Category, Price, Quantity (tab or comma between). */
export type ImportRow = { line: number; name: string; category: string; priceCents: number; quantity: number; error: string | null };
export function parseImport(text: string, categories: string[]): ImportRow[] {
  const known = new Map(categories.map((c) => [c.toLowerCase(), c]));
  const out: ImportRow[] = [];
  String(text ?? "").split(/\r?\n/).slice(0, 201).forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = (raw.includes("\t") ? raw.split("\t") : raw.split(",")).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /^name$/i.test(cells[0] ?? "")) return; // a heading row
    const [name = "", cat = "", price = "", qty = "1"] = cells;
    const cents = Math.round(Number(price.replace(/[$,]/g, "")) * 100);
    let error: string | null = null;
    if (!name || name.length > 120 || /[<>]/.test(name)) error = "Name missing or not plain words";
    else if (!known.has(cat.toLowerCase())) error = `No category called "${cat}"`;
    else if (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000) error = "Price is not a number";
    else if (!/^\d{1,3}$/.test(qty || "1")) error = "Quantity is not a whole number";
    out.push({ line: i + 1, name, category: known.get(cat.toLowerCase()) ?? cat, priceCents: Number.isFinite(cents) ? cents : 0, quantity: Number(qty || 1), error });
  });
  return out.slice(0, 200);
}
/** Adds the rows without errors, each turned off. Nothing is added when any row has an error. record: auditLog "catalog.item_import". */
export async function importItems(text: string, who: Who): Promise<number[]> {
  ownerOnly(who);
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
  const rows = parseImport(text, cats.map((c) => c.name));
  if (!rows.length) throw new ItemToolError("Paste at least one row.");
  const bad = rows.find((r) => r.error);
  if (bad) throw new ItemToolError(`Line ${bad.line}: ${bad.error}. Nothing was added.`);
  const ids: number[] = [];
  for (const r of rows) {
    const [p] = await db.insert(schema.products).values({ categoryId: cats.find((c) => c.name === r.category)!.id, name: r.name, priceCents: r.priceCents, quantity: r.quantity, active: false } as typeof schema.products.$inferInsert).returning({ id: schema.products.id });
    ids.push(p.id);
  }
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "catalog.item_import", entityType: "product", entityId: String(ids[0]), after: { count: ids.length, ids, active: false } });
  return ids;
}

/** A233: the same change to many items: move to a category, turn off, or add a tag. Never prices, never turning on. */
export async function bulkEdit(ids: number[], op: string, value: string, who: Who): Promise<number> {
  ownerOnly(who);
  const list = [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0).slice(0, 300);
  if (!list.length) throw new ItemToolError("Tick at least one item.");
  const found = (await db.select({ id: schema.products.id }).from(schema.products).where(inArray(schema.products.id, list))).map((r) => r.id);
  if (op === "category") {
    const [c] = await db.select({ id: schema.categories.id }).from(schema.categories).where(eq(schema.categories.id, Number(value))).limit(1);
    if (!c) throw new ItemToolError("Choose a category.");
    await db.update(schema.products).set({ categoryId: c.id }).where(inArray(schema.products.id, found));
  } else if (op === "off") {
    await db.update(schema.products).set({ active: false }).where(inArray(schema.products.id, found));
  } else if (op === "tag") {
    const tag = plain(value, 30);
    if (!tag) throw new ItemToolError("Type the tag.");
    const ex = await extrasFor(found);
    for (const id of found) {
      const cur = ex.get(id);
      const tags = [...new Set([...(cur?.tags ?? []), tag])].slice(0, 15);
      await db.insert(schema.itemExtras).values({ productId: id, tags }).onConflictDoUpdate({ target: schema.itemExtras.productId, set: { tags, updatedAt: new Date() } });
    }
  } else throw new ItemToolError("Choose what to change.");
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "catalog.item_bulk", entityType: "product", entityId: String(found[0] ?? 0), after: { op, value, ids: found } });
  return found.length;
}

/** A771: totals under the list: items, units owned, and what all units are worth at their price. */
export function totals(items: { quantity: number; priceCents: number; active: boolean }[]) {
  return {
    items: items.length,
    on: items.filter((i) => i.active).length,
    units: items.reduce((a, i) => a + i.quantity, 0),
    valueCents: items.reduce((a, i) => a + i.quantity * i.priceCents, 0),
  };
}

export async function catalogForTools() {
  return db.select().from(schema.products).where(isNull(schema.products.trashedAt)).orderBy(schema.products.categoryId, schema.products.sortOrder, schema.products.id);
}
