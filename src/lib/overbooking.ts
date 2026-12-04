import { sql } from "drizzle-orm";

/*
 * Main proof 4 (Dec 3, 2026), checklist A259 (Complete Rental Appendix A p32, "Shortage threshold / allow overbooking:
 * allow booking beyond stock for certain items, you will sub-rent"). This is Main's open question Q-3 / difference D-3
 * (Website-First p6 "prevent negative stock" against checklist 259). Every option is built; today's rule is the default:
 *
 *  overbookingMode (selector):
 *   - "never" (the default, today): a booking can never take more units than the item has, on any channel.
 *   - "owner": only the Owner, only on Admin New Booking (and Edit Order), only for the items on the Owner's list
 *     overbookItems, and never more than the extra units set there. The phone line and the website never overbook.
 *   - "staff": the same, for any Owner or Secretary booking on Admin, with the warning on New Booking.
 *  overbookItems: one "item number: extra units" per line (the same format as the spare units list).
 *
 * The extra units are added to the item's count only inside the same locked booking step (reserveInTx), after every
 * other rule (accessories, packages and laser packs are never overbooked). Each overbooked booking writes the activity
 * log row "order.overbooked" (item, units short), so the Owner knows what to sub-rent. Nothing is charged or sent.
 */

export type OverbookMode = "never" | "owner" | "staff";
export const OVERBOOK_MODES: readonly OverbookMode[] = ["never", "owner", "staff"];
export const overbookMode = (v: unknown): OverbookMode => (v === "owner" || v === "staff" ? v : "never");

/** The overbookItems list: item id -> extra units (bad lines are skipped). */
export function parseOverbookItems(raw: unknown): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const m = /^\s*(\d{1,9})\s*:\s*(\d{1,3})\s*$/.exec(line);
    if (m && Number(m[1]) > 0 && Number(m[2]) > 0) out.set(Number(m[1]), Number(m[2]));
  }
  return out;
}

/** Admin check for overbookItems: null when fine. */
export function overbookItemsRule(v: string): string | null {
  for (const line of v.split(/\r?\n/)) if (line.trim() && !/^\s*\d{1,9}\s*:\s*\d{1,3}\s*$/.test(line)) return "One line per item: the item number, a colon, then the extra units (for example 12: 2).";
  return null;
}

/** Whether this staff role may overbook under this mode (Admin only; the phone and the website never). */
export const roleMayOverbook = (mode: OverbookMode, role: string | null | undefined) => (mode === "owner" ? role === "owner" : mode === "staff" ? role === "owner" || role === "secretary" : false);

/** The extra units every item may take for this role (empty = none; always empty with the mode "never"). */
export function overbookExtras(st: Record<string, unknown>, role: string | null | undefined): Map<number, number> {
  return roleMayOverbook(overbookMode(st.overbookingMode), role) ? parseOverbookItems(st.overbookItems) : new Map();
}

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Inside the booking step: the extra units of one item for this role, read through the caller's connection. */
export async function overbookExtraFor(exec: Exec, productId: number, role: string | null | undefined): Promise<number> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('overbookingMode', 'overbookItems')`);
  const st = Object.fromEntries((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  return overbookExtras(st, role).get(productId) ?? 0;
}
