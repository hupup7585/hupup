import { and, asc, eq, ilike, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B49 (Complete Rental p8 §6.1: "Item search must show live availability, remaining quantity, price,
 * relevant attributes, accessories, alternatives, and conflicts"). One staff search that puts together what already
 * exists, read only:
 *  - available and owned: the same check a booking's save uses (checkBookable: shared stock, laser pools, packages,
 *    accessories, buffers and blocks as the Owner set them);
 *  - price: the item's Catalog price per day (office staff only; a delivery caller never gets it);
 *  - attributes: the item's equipment details (staff only);
 *  - accessories: what each unit needs, while Accessories Are Limited Stock is on (WF-16);
 *  - alternatives: when none is free, the next size up and down that is free and the nearest free days (never
 *    swapped in by itself: staff choose);
 *  - conflicts: the orders that hold it that day.
 * Owner switch itemSearchOn, Off to start: searchItems answers null and the staff route answers 404 (today).
 */
export type ItemSearchRow = {
  itemId: number;
  name: string;
  category: string | null;
  owned: number;
  available: number;
  priceCents?: number;
  attributes: Record<string, string>;
  accessories: { itemId: number; name: string; perUnit: number }[];
  alternatives: { sizes: { itemId: number; name: string }[]; daysBefore: string | null; daysAfter: string | null } | null;
  conflicts: { orderId: number; status: string; qty: number }[];
};

export async function itemSearchOn(): Promise<boolean> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return s.itemSearchOn === true || s.itemSearchOn === "true";
}

export async function searchItems(input: { q: string; date: string; withPrice: boolean; limit?: number }): Promise<ItemSearchRow[] | null> {
  if (!(await itemSearchOn())) return null;
  const q = input.q.replace(/[%_\\]/g, " ").trim().slice(0, 60);
  const products = await db
    .select({ p: schema.products, cat: schema.categories.name })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(and(eq(schema.products.active, true), isNull(schema.products.trashedAt), q ? ilike(schema.products.name, `%${q}%`) : sql`true`))
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.id))
    .limit(Math.min(50, Math.max(1, input.limit ?? 20)));
  const settings = await (await import("@/lib/settings")).getSettings();
  const av = await import("@/lib/services/availability");
  const pickup = av.pickupDateFor(input.date, settings);
  const s = settings as unknown as Record<string, unknown>;
  const { parseAccessoryNeeds } = await import("@/lib/accessory-needs");
  const needs = s.accessoryStockCheck === true ? parseAccessoryNeeds(s.accessoryNeeds) : new Map();
  const names = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products)).map((r) => [r.id, r.name]));
  const out: ItemSearchRow[] = [];
  for (const { p, cat } of products) {
    const available = Math.max(0, await av.checkBookable(p.id, p.quantity, input.date, db, pickup));
    let alternatives: ItemSearchRow["alternatives"] = null;
    if (available < 1) {
      const sizes: { itemId: number; name: string }[] = [];
      for (const dir of [1, -1] as const) {
        const x = await av.nearestSize({ id: p.id, quantity: p.quantity, categoryId: p.categoryId, sizeOrder: p.sizeOrder }, input.date, dir, settings, pickup);
        if (x) sizes.push({ itemId: x.id, name: x.name });
      }
      const days = await av.nearbyDays({ id: p.id, quantity: p.quantity }, input.date, settings);
      alternatives = { sizes, daysBefore: days.before, daysAfter: days.after };
    }
    const held = await db.execute(sql`
      SELECT o.id AS order_id, o.status AS status, SUM(oi.qty)::int AS qty
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = ${p.id}
        AND o.event_date <= ${input.date}::date AND coalesce(o.pickup_date, o.event_date) > ${input.date}::date
        AND (o.status IN ('CONFIRMED','DELIVERED','NEEDS_ATTENTION') OR (o.status IN ('HOLD','PENDING_PAYMENT','ON_HOLD') AND (o.hold_expires_at IS NULL OR o.hold_expires_at > now())))
      GROUP BY 1, 2 ORDER BY 1`);
    out.push({
      itemId: p.id,
      name: p.name,
      category: cat ?? null,
      owned: p.quantity,
      available,
      ...(input.withPrice ? { priceCents: p.priceCents } : {}),
      attributes: (p.details ?? {}) as Record<string, string>,
      accessories: (needs.get(p.id) ?? []).map((n: { accessoryProductId: number; qtyPerUnit: number }) => ({ itemId: n.accessoryProductId, name: names.get(n.accessoryProductId) ?? `Item ${n.accessoryProductId}`, perUnit: n.qtyPerUnit })),
      alternatives,
      conflicts: (held.rows as { order_id: number; status: string; qty: number }[]).map((r) => ({ orderId: Number(r.order_id), status: String(r.status), qty: Number(r.qty) })),
    });
  }
  return out;
}
