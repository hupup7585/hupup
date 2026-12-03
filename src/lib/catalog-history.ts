import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-3.3-4 (Dec 3, 2026): Catalog change history and restore. Every item and category change is already in
 * the activity log with its old and new values (WF-14); this shows them on Catalog and lets the Owner put one change
 * back. Behind catalogHistoryOn (default Off = no list, as today).
 *
 * Only the price, the units owned and on/off (items), and on/off and the list order (categories) are put back here.
 * A name, a category or a phone key changes what the phone menu reads, so those are changed with Edit, where their own
 * checks run. A value changed again since is not put back (the later change must be put back first).
 */
export const catalogHistoryOn = (s: Record<string, unknown>) => s.catalogHistoryOn === true;

export const HISTORY_ACTIONS = ["catalog.item_changed", "catalog.price_changed", "catalog.category_changed", "catalog.change_restored"] as const;
const RESTORABLE: Record<"product" | "category", readonly string[]> = { product: ["priceCents", "quantity", "active"], category: ["active", "sortOrder"] };
export const FIELD_LABEL: Record<string, string> = { name: "Name", priceCents: "Price", quantity: "Units Owned", categoryId: "Category", active: "Active", sortOrder: "List Order", ivrDigit: "Phone Key" };

export class HistoryError extends Error {}

export type CatalogChange = { id: number; at: Date; action: string; entityType: "product" | "category"; entityId: number; name: string; userName: string | null; before: Record<string, unknown>; after: Record<string, unknown>; restorable: string[] };

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export async function recentCatalogChanges(limit = 40): Promise<CatalogChange[]> {
  const rows = await db
    .select({ id: schema.auditLog.id, at: schema.auditLog.createdAt, action: schema.auditLog.action, entityType: schema.auditLog.entityType, entityId: schema.auditLog.entityId, before: schema.auditLog.before, after: schema.auditLog.after, userName: schema.adminUsers.name })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(inArray(schema.auditLog.action, [...HISTORY_ACTIONS]))
    .orderBy(desc(schema.auditLog.id))
    .limit(limit);
  const pids = rows.filter((r) => r.entityType === "product").map((r) => Number(r.entityId));
  const cids = rows.filter((r) => r.entityType === "category").map((r) => Number(r.entityId));
  const pn = new Map((pids.length ? await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, pids)) : []).map((p) => [p.id, p.name]));
  const cn = new Map((cids.length ? await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).where(inArray(schema.categories.id, cids)) : []).map((c) => [c.id, c.name]));
  return rows
    .filter((r) => r.entityType === "product" || r.entityType === "category")
    .map((r) => {
      const type = r.entityType as "product" | "category";
      const before = obj(r.before);
      return {
        id: r.id,
        at: r.at,
        action: r.action,
        entityType: type,
        entityId: Number(r.entityId),
        name: (type === "product" ? pn : cn).get(Number(r.entityId)) ?? "(removed)",
        userName: r.userName ?? null,
        before,
        after: obj(r.after),
        restorable: r.action === "catalog.change_restored" ? [] : Object.keys(before).filter((k) => RESTORABLE[type].includes(k)),
      };
    });
}

/** Puts back the old values of one logged change (only the restorable fields, and only those not changed again). */
export async function restoreCatalogChange(auditId: number, userId: number | null): Promise<{ name: string; fields: string[] }> {
  const [row] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.id, auditId), inArray(schema.auditLog.action, ["catalog.item_changed", "catalog.price_changed", "catalog.category_changed"]))).limit(1);
  if (!row) throw new HistoryError("That change is not on the list.");
  const type = row.entityType === "category" ? "category" : "product";
  const id = Number(row.entityId);
  const before = obj(row.before);
  const after = obj(row.after);
  const keys = Object.keys(before).filter((k) => RESTORABLE[type].includes(k));
  if (!keys.length) throw new HistoryError("This change is to a name, a category or a phone key. Change it with Edit, where the phone menu checks run.");
  const table = type === "product" ? schema.products : schema.categories;
  const [now] = (await db.select().from(table).where(eq(table.id, id)).limit(1)) as Record<string, unknown>[];
  if (!now) throw new HistoryError("That item or category is no longer in Catalog.");
  if (type === "product" && now.trashedAt) throw new HistoryError("That item is in Garbage. Restore it first."); // audit (Dec 3, 2026)
  const moved = keys.filter((k) => now[k] !== after[k]);
  if (moved.length) throw new HistoryError(`${moved.map((k) => FIELD_LABEL[k] ?? k).join(" and ")} changed again since. Put the later change back first.`);
  const set: Record<string, unknown> = {};
  for (const k of keys) {
    const v = before[k];
    if (k === "active" ? typeof v !== "boolean" : !Number.isInteger(v) || (v as number) < 0) throw new HistoryError("The old value is not complete, so it was not put back.");
    set[k] = v;
  }
  await db.update(table).set(set as never).where(eq(table.id, id));
  if (type === "product") {
    if ("priceCents" in set) await (await import("@/lib/product-prices")).recordPriceChange(id, set.priceCents as number, userId, "Put back from Catalog Change History").catch((e) => console.error("[price history]", e));
    if ("quantity" in set) await (await import("@/lib/units")).syncQuantity(id);
    // audit (Dec 3, 2026): as Save Item, recordings that speak this price are flagged
    if ("priceCents" in set && now.priceCents !== set.priceCents) {
      const [cat] = await db.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, Number(now.categoryId)));
      if (cat) await (await import("@/lib/recording-flags")).linkedValueChanged(`product:${cat.name}:${now.sizeOrder ?? ""}`, Number(now.priceCents), set.priceCents as number);
    }
  }
  await db.insert(schema.auditLog).values({ userId, action: "catalog.change_restored", entityType: type, entityId: String(id), before: Object.fromEntries(keys.map((k) => [k, now[k]])), after: { ...set, fromChange: auditId } });
  return { name: String(now.name ?? ""), fields: keys.map((k) => FIELD_LABEL[k] ?? k) };
}

export function showValue(k: string, v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (k === "priceCents" && typeof v === "number") return `$${(v / 100).toFixed(2)}`;
  if (k === "active") return v ? "On" : "Off";
  return String(v);
}
