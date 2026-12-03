import { sql } from "drizzle-orm";

/**
 * Main plan row 24 (WF-33 / CR-14 damage waiver; Abraham approved Dec 3, 2026, 1:39 PM ET: "a damage waiver that
 * CHARGES the customer stays Off and Owner-only"; new customer-facing words stay draft and off until approved).
 *
 * With the Owner's switch damageWaiverOn (Payments group, so Owner only; Off by default = today), a new booking made on
 * New Booking gets one service line: the percent set (damageWaiverPercent) of its item prices, under the line name
 * the Owner approved (damageWaiverLineName). The line name is customer-facing (pay page, receipt, invoice), so it is a
 * wording setting: empty (the default) means no waiver line at all, even with the switch on. Staff can take the line
 * off like any service. Nothing is ever charged by itself: it only raises the amount due.
 *
 * Hooked in one place: createOrderWithItems in orders.ts, next to the automatic added fees (deep check A-22).
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";

export type WaiverSettings = Record<string, unknown>;

/** The waiver percent the Owner set: more than 0 and at most 50, else null. */
export function waiverPercent(raw: unknown): number | null {
  const t = String(raw ?? "").trim().replace(/%$/, "").trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return null;
  const v = Number(t);
  return v > 0 && v <= 50 ? v : null;
}

export const checkWaiverPercent = (v: string): string | null => (!v.trim() || waiverPercent(v) !== null ? null : "A percent more than 0 and at most 50, for example 8, or empty.");

/** The waiver line for a booking whose items come to `itemsCents`, or null (switch Off, no percent or no approved name). */
export function waiverLine(s: WaiverSettings, itemsCents: number): { name: string; amountCents: number; taxable: boolean } | null {
  if (!on(s.damageWaiverOn)) return null;
  const pct = waiverPercent(s.damageWaiverPercent);
  const name = String(s.damageWaiverLineName ?? "").replace(/\s+/g, " ").trim();
  if (pct === null || !name || itemsCents <= 0) return null;
  const amountCents = Math.round((itemsCents * pct) / 100);
  return amountCents > 0 ? { name: name.slice(0, 80), amountCents, taxable: s.damageWaiverTaxed !== false && s.damageWaiverTaxed !== "false" } : null;
}

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Adds the waiver line to a new booking inside its own transaction; returns the amount added (0 = none, as today). */
export async function addWaiverInTx(tx: Exec, orderId: number): Promise<number> {
  const rows = (await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('damageWaiverOn', 'damageWaiverPercent', 'damageWaiverLineName', 'damageWaiverTaxed')`)).rows as { key: string; value: unknown }[];
  const s: WaiverSettings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (!on(s.damageWaiverOn)) return 0;
  // the item prices with the customer now on the order (a customer price list counts), only while the waiver is on
  await (await import("@/lib/orders")).recalcSubtotal(tx as never, orderId);
  const items = Number(((await tx.execute(sql`SELECT COALESCE(SUM(qty * unit_price_cents), 0) AS c FROM order_items WHERE order_id = ${orderId}`)).rows[0] as { c: number | string }).c);
  const line = waiverLine(s, items);
  if (!line) return 0;
  await tx.execute(sql`INSERT INTO order_services (order_id, name, amount_cents, taxable) VALUES (${orderId}, ${line.name}, ${line.amountCents}, ${line.taxable})`);
  await tx.execute(sql`UPDATE orders SET services_cents = COALESCE(services_cents, 0) + ${line.amountCents} WHERE id = ${orderId}`);
  return line.amountCents;
}
