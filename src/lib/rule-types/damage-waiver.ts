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

const WAIVER_KEYS = ["damageWaiverOn", "damageWaiverPercent", "damageWaiverLineName", "damageWaiverTaxed", "damageWaiverOptional", "damageWaiverExcludedItems"];

async function waiverSettings(tx: Exec): Promise<WaiverSettings> {
  const rows = (await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN (${sql.join(WAIVER_KEYS.map((k) => sql`${k}`), sql`, `)})`)).rows as { key: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Main proof 3 (checklist A159): the items the Owner left out of the waiver, one a line (Catalog name or # and number). */
export function waiverExcluded(raw: unknown): string[] {
  return String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean);
}

/**
 * The item prices the waiver counts: the item lines only (never delivery or services: checklist A160), less the items
 * the Owner left out (damageWaiverExcludedItems, empty = none, as today).
 */
export async function waiverItemsCents(tx: Exec, orderId: number, s: WaiverSettings): Promise<number> {
  const ex = waiverExcluded(s.damageWaiverExcludedItems);
  const rows = (await tx.execute(sql`SELECT oi.product_id, p.name, oi.qty * oi.unit_price_cents AS c FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId}`)).rows as { product_id: number; name: string; c: number | string }[];
  return rows.filter((r) => !ex.includes(String(r.name).trim().toLowerCase()) && !ex.includes(`#${r.product_id}`)).reduce((n, r) => n + Number(r.c), 0);
}

export const WAIVER_FEE_ID = "damage-waiver";

/** Main proof 3 (A158): with the waiver optional, the line staff can add on the order page (null = not offered). */
export async function waiverOfferFor(orderId: number, exec?: Exec): Promise<{ id: string; name: string; amountCents: number; taxed: boolean } | null> {
  const tx = exec ?? ((await import("@/lib/db")).db as unknown as Exec);
  const s = await waiverSettings(tx);
  if (!on(s.damageWaiverOn) || !on(s.damageWaiverOptional)) return null;
  const line = waiverLine(s, await waiverItemsCents(tx, orderId, s));
  return line ? { id: WAIVER_FEE_ID, name: line.name, amountCents: line.amountCents, taxed: line.taxable } : null;
}

/** Adds the waiver line to a new booking inside its own transaction; returns the amount added (0 = none, as today). */
export async function addWaiverInTx(tx: Exec, orderId: number): Promise<number> {
  const s = await waiverSettings(tx);
  if (!on(s.damageWaiverOn)) return 0;
  // Main proof 3 (damageWaiverOptional, Off = today): the customer chooses, so it is not added by itself; staff add it
  // from the order page's Add Service list (Added Fees) when the customer says yes (checklist A158)
  if (on(s.damageWaiverOptional)) return 0;
  // the item prices with the customer now on the order (a customer price list counts), only while the waiver is on
  await (await import("@/lib/orders")).recalcSubtotal(tx as never, orderId);
  const items = await waiverItemsCents(tx, orderId, s);
  const line = waiverLine(s, items);
  if (!line) return 0;
  await tx.execute(sql`INSERT INTO order_services (order_id, name, amount_cents, taxable) VALUES (${orderId}, ${line.name}, ${line.amountCents}, ${line.taxable})`);
  await tx.execute(sql`UPDATE orders SET services_cents = COALESCE(services_cents, 0) + ${line.amountCents} WHERE id = ${orderId}`);
  return line.amountCents;
}
