import { sql } from "drizzle-orm";

/**
 * Complete Rental p6 §4 (CR-B31, Main proof part 1, Dec 3, 2026): "Order line: pricing snapshot, tax category/rate,
 * taxable basis, overrides, source rule." The line's price (unit_price_cents) and its source rule (price_rule, WF-27)
 * are already kept on order_items. This adds the rest, per line, each time the order is priced: its tax category,
 * whether it is taxed, the order's tax rate, the taxable amount and the overrides in effect (a price set by hand, a
 * tax-exempt order).
 *
 * Behind the Owner's switch lineTaxSnapshotOn (default Off = nothing written, one read). Kept in record_profiles
 * (entity_type "order", migration 0191), never on the order's own columns, so no total or tax ever changes here.
 */

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };
const yes = (v: unknown) => v === true || v === "true" || v === "on";

export type LineTax = { productId: number; qty: number; unitCents: number; category: string | null; taxed: boolean; ratePercent: string | null; taxableCents: number; rule: string | null };
export type OrderLineTax = { at: string; taxExempt: boolean; handPriceCents: number | null; lines: Record<string, LineTax> };

export async function stampLineTax(exec: Exec, orderId: number): Promise<number> {
  const st = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('lineTaxSnapshotOn', 'taxCategoriesOn', 'taxCategoryList')`)).rows as { key: string; value: unknown }[];
  const s: Record<string, unknown> = Object.fromEntries(st.map((r) => [r.key, r.value]));
  if (!yes(s.lineTaxSnapshotOn)) return 0;
  const { categoryUntaxed, itemTaxCategory } = await import("@/lib/tax-categories");
  const o = (await exec.execute(sql`SELECT tax_percent, tax_exempt, hand_price_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { tax_percent: string | null; tax_exempt: boolean | null; hand_price_cents: number | null } | undefined;
  if (!o) return 0;
  const rows = (await exec.execute(sql`SELECT oi.id, oi.product_id, oi.qty, oi.unit_price_cents, oi.price_rule, p.details FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId} ORDER BY oi.id`)).rows as {
    id: number;
    product_id: number;
    qty: number;
    unit_price_cents: number;
    price_rule: unknown;
    details: unknown;
  }[];
  const exempt = o.tax_exempt === true;
  const lines: Record<string, LineTax> = {};
  for (const r of rows) {
    const category = itemTaxCategory(typeof r.details === "string" ? JSON.parse(r.details) : r.details);
    const taxed = !exempt && !categoryUntaxed(category, s);
    const rule = r.price_rule ? (typeof r.price_rule === "string" ? JSON.parse(r.price_rule) : r.price_rule) : null;
    lines[String(r.id)] = {
      productId: Number(r.product_id),
      qty: Number(r.qty),
      unitCents: Number(r.unit_price_cents),
      category,
      taxed,
      ratePercent: o.tax_percent,
      taxableCents: taxed ? Number(r.qty) * Number(r.unit_price_cents) : 0,
      rule: rule && typeof rule === "object" && "name" in rule ? `${(rule as { name: string }).name} v${(rule as { version: number }).version}` : null,
    };
  }
  const data: OrderLineTax = { at: new Date().toISOString(), taxExempt: exempt, handPriceCents: o.hand_price_cents, lines };
  await exec.execute(sql`INSERT INTO record_profiles (entity_type, entity_id, data, updated_at) VALUES ('order', ${orderId}, ${JSON.stringify(data)}::jsonb, now())
    ON CONFLICT (entity_type, entity_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`);
  return rows.length;
}

/** The order's latest line snapshot (null = none written: the switch was off). */
export async function lineTaxSnapshot(exec: Exec, orderId: number): Promise<OrderLineTax | null> {
  const r = (await exec.execute(sql`SELECT data FROM record_profiles WHERE entity_type = 'order' AND entity_id = ${orderId} LIMIT 1`)).rows[0] as { data: unknown } | undefined;
  if (!r) return null;
  return (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as OrderLineTax;
}
