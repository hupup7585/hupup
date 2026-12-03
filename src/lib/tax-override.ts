/**
 * New plan WF-37 (Website-First p.7 §6: "require a reason and permission for manual price/tax override", Dec 3, 2026).
 * Behind the Owner switch taxOverrideOn (General Settings), OFF by default: off = exactly today (no box, no override can
 * be set, nothing is stored, so every price works as before).
 *
 * While on, on the order page, the Owner (or someone the Owner gave the tick "Change an Order's Sales Tax by Hand",
 * Staff > Roles) sets one order's sales tax to an amount, or to no sales tax ($0), with a reason. A Delivery login never
 * can, even with the tick. The before and after tax and total, who and the reason go in Activity (audit log) and in the
 * order's Status History, like the hand price.
 *
 * Where it is kept: app_settings key `tax_override:order:<id>` (no migration; the same place the one-discount note of
 * an order is kept).
 *
 * A later recalculation KEEPS it (the same as the hand price, which stays until "Back to the usual price"): every place
 * that works the tax out again (recalcSubtotal after an item edit, ensurePriced, the tax-exempt box, services, the
 * booking's tax rounding) calls reapplyTaxOverride at its end, which puts the set amount back and moves the total by the
 * difference. It stays until someone takes it back ("Back to the Usual Tax"), which is always allowed (also with the
 * switch off, so no order is stuck), and is logged. The Tax Exempt box does not clear it either: the amount set here wins.
 *
 * Never charges or refunds: only the order's tax and total change. A payment link made afterwards charges the new total
 * (the balance due), as with every other order change; money already paid stays as it was.
 */
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const TAX_OVERRIDE_MAX_CENTS = 1_000_000;
export const TAX_REASON_MIN = 5;
export const TAX_REASON_MAX = 300;
export const TAX_OVERRIDE_TICK = "action:taxOverride";

export type TaxOverride = { cents: number; noTax: boolean; reason: string; by: string; byUserId: number | null; at: string; usualCents: number };
type Exec = Pick<typeof db, "execute">;
type Staff = { userId: number | null; role: string; name?: string | null };

const keyOf = (orderId: number) => `tax_override:order:${orderId}`;
const m = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;

export class TaxOverrideError extends Error {}

export async function taxOverrideOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  const v = ((await getSettings()) as unknown as Record<string, unknown>).taxOverrideOn;
  return v === true || v === "true" || v === "on";
}

/** "12" / "$1,012.50" -> cents; null when it is not an amount. */
export function parseTaxAmount(raw: string): number | null {
  const t = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c >= 0 && c <= TAX_OVERRIDE_MAX_CENTS ? c : null;
}

export async function getTaxOverride(orderId: number, exec: Exec = db): Promise<TaxOverride | null> {
  const row = (await exec.execute(sql`SELECT value FROM app_settings WHERE key = ${keyOf(orderId)} LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const v = row?.value as TaxOverride | string | undefined;
  const o = typeof v === "string" ? (JSON.parse(v) as TaxOverride) : v;
  return o && typeof o.cents === "number" ? o : null;
}

/**
 * Why this person cannot set or take back a tax override, or null. Delivery: never. Setting a new one needs the switch;
 * taking one back does not. Not the Owner: the tick "Change an Order's Sales Tax by Hand".
 */
export async function taxOverrideRefusal(staff: Staff, setting: boolean): Promise<string | null> {
  if (staff.role === "delivery") return "A Delivery login cannot change an order's sales tax.";
  if (setting && !(await taxOverrideOn())) return "Sales tax by hand is turned off (General Settings).";
  if (staff.role === "owner") return null;
  return (await import("@/lib/staff-perms")).actionRefusal(staff as never, TAX_OVERRIDE_TICK);
}

/**
 * Puts a set tax back after the tax was worked out again: tax = the set amount, total moved by the difference (the
 * services' tax stays inside it, never more than the set amount). Nothing set, or the order not priced yet: nothing.
 */
export async function reapplyTaxOverride(exec: Exec, orderId: number): Promise<void> {
  const ov = await getTaxOverride(orderId, exec);
  if (!ov) return;
  const o = (await exec.execute(sql`SELECT tax_cents, total_cents, services_tax_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { tax_cents: number; total_cents: number | null; services_tax_cents: number } | undefined;
  if (!o || o.total_cents === null) return;
  const tax = Number(o.tax_cents);
  if (tax === ov.cents) return;
  const total = Number(o.total_cents) - tax + ov.cents;
  await exec.execute(sql`UPDATE orders SET tax_cents = ${ov.cents}, total_cents = ${total}, services_tax_cents = ${Math.min(Number(o.services_tax_cents ?? 0), ov.cents)}, updated_at = now() WHERE id = ${orderId}`);
}

async function record(orderId: number, status: string, staff: Staff, line: string, action: string, before: Record<string, unknown>, after: Record<string, unknown>) {
  await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: status as never, toStatus: status as never, userId: staff.userId, reason: line.slice(0, 1000) });
  await db.insert(schema.auditLog).values({ userId: staff.userId, action, entityType: "order", entityId: String(orderId), before, after });
}

/**
 * Set one order's sales tax by hand: `cents` (an amount) or `noTax` ($0). A reason is required. Refused with the switch
 * off, for a Delivery login, without the tick, on a cancelled order or one not priced yet. Logged with before and after.
 */
export async function setTaxOverride(orderId: number, choice: { cents: number | null; noTax: boolean }, reason: string, staff: Staff): Promise<{ ok: boolean; message: string }> {
  const no = await taxOverrideRefusal(staff, true);
  if (no) return { ok: false, message: `Not saved. ${no}` };
  const why = String(reason ?? "").replace(/\s+/g, " ").trim();
  if (why.length < TAX_REASON_MIN || why.length > TAX_REASON_MAX) return { ok: false, message: `Not saved. Write the reason (${TAX_REASON_MIN} to ${TAX_REASON_MAX} letters).` };
  const cents = choice.noTax ? 0 : choice.cents;
  if (cents === null || !Number.isInteger(cents) || cents < 0 || cents > TAX_OVERRIDE_MAX_CENTS) return { ok: false, message: "Not saved. Write the sales tax in dollars and cents (for example: 12.50)." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (o.status === "CANCELLED") return { ok: false, message: "This order is cancelled." };
  if (o.totalCents === null) return { ok: false, message: "Not saved. This order is not priced yet: price it first (Send Payment Link or Edit Order)." };
  const was = await getTaxOverride(orderId);
  const name = staff.name || staff.role;
  const ov: TaxOverride = { cents, noTax: Boolean(choice.noTax), reason: why, by: name, byUserId: staff.userId, at: new Date().toISOString(), usualCents: was ? was.usualCents : o.taxCents };
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${keyOf(orderId)}, ${JSON.stringify(ov)}::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  await reapplyTaxOverride(db, orderId);
  const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  await record(
    orderId,
    o.status,
    staff,
    `Sales tax set by hand to ${m(cents)}${choice.noTax ? " (no sales tax)" : ""} (was ${m(o.taxCents)}) by ${name}: ${why}`,
    "order.tax_override_set",
    { taxCents: o.taxCents, totalCents: o.totalCents, override: was },
    { taxCents: after.taxCents, totalCents: after.totalCents, noTax: ov.noTax, reason: why, by: name },
  );
  const paidNote = after.paidCents > (after.totalCents ?? Infinity) ? " The order is now paid more than its total: refund the difference." : "";
  return { ok: true, message: `Saved: the sales tax is ${m(cents)} (was ${m(o.taxCents)}). Nothing was charged or refunded.${paidNote}` };
}

/** Take a tax override back: the tax is worked out again as usual. Always allowed (not for Delivery; tick as above). Logged. */
export async function clearTaxOverride(orderId: number, staff: Staff, reason = ""): Promise<{ ok: boolean; message: string }> {
  const no = await taxOverrideRefusal(staff, false);
  if (no) return { ok: false, message: `Not saved. ${no}` };
  const was = await getTaxOverride(orderId);
  if (!was) return { ok: false, message: "This order already has the usual sales tax." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  await db.execute(sql`DELETE FROM app_settings WHERE key = ${keyOf(orderId)}`);
  // worked out again the usual way: an order with items through recalcSubtotal, a custom charge through the tax rate
  const [line] = await db.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).limit(1);
  if (line) await (await import("@/lib/orders")).recalcSubtotal(db as never, orderId);
  else await (await import("@/lib/tax-exempt")).repriceTax(orderId);
  const { ensurePriced } = await import("@/lib/order-pricing");
  await ensurePriced(orderId).catch(() => false);
  const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const name = staff.name || staff.role;
  const why = String(reason ?? "").replace(/\s+/g, " ").trim();
  await record(
    orderId,
    o.status,
    staff,
    `Sales tax back to the usual amount (${m(after?.taxCents)}, was ${m(o.taxCents)} set by hand) by ${name}${why ? `: ${why}` : ""}`,
    "order.tax_override_removed",
    { taxCents: o.taxCents, totalCents: o.totalCents, override: was },
    { taxCents: after?.taxCents ?? null, totalCents: after?.totalCents ?? null, reason: why || "Back to the usual sales tax", by: name },
  );
  return { ok: true, message: `Back to the usual sales tax: ${m(after?.taxCents)}.` };
}
