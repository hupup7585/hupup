import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO, TZ } from "@/lib/dates";

/**
 * Equipment care log (deep check A-17, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default: nothing shows and nothing
 * is blocked until the Owner turns on "Care reminders" in All Settings.
 * - Per unit: last cleaned, last inspected, next inspection due, rentals since the last inspection, repair history (care
 *   notes marked repair, and the Books expenses entered for that item).
 * - Rules: an inspection is due after N rentals and/or every N days since the last one (0 = that rule is off). A unit
 *   never inspected counts from the day it was added.
 * - Due: a yellow "Inspection Due" on the unit and on its Deliveries stop. With "Block booking when inspection is
 *   overdue" also on, an overdue unit is skipped when units are assigned to a new booking (another free unit is used).
 * Care entries are saved in the activity log (action unit.care_cleaned / unit.care_inspected / unit.care_repair), so no
 * new table is needed and every entry shows who and when.
 */
export type CareKind = "cleaned" | "inspected" | "repair";
export const CARE_KINDS: CareKind[] = ["cleaned", "inspected", "repair"];
export const CARE_LABEL: Record<CareKind, string> = { cleaned: "Cleaned", inspected: "Inspected", repair: "Repair" };

export type CareRules = { on: boolean; everyRentals: number; everyDays: number; block: boolean };
const int = (v: unknown, max: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};
export function careRules(st: Record<string, unknown>): CareRules {
  return { on: st.careRemindersOn === true, everyRentals: int(st.careInspectEveryRentals, 1000), everyDays: int(st.careInspectEveryDays, 3650), block: st.careRemindersOn === true && st.careBlockOverdue === true };
}
/** The settings (with the time-only rules) for the booking block, read before any transaction. */
export async function loadCareSettings(): Promise<Record<string, unknown> | undefined> {
  try {
    return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
export async function loadCareRules(): Promise<CareRules> {
  try {
    return careRules((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  } catch {
    return { on: false, everyRentals: 0, everyDays: 0, block: false };
  }
}

export async function recordCare(unitId: number, kind: CareKind, note: string, userId: number | null, onDay?: string, stepsDone?: string[]) {
  if (!CARE_KINDS.includes(kind)) throw new Error("Choose what was done.");
  const [u] = await db.select({ id: schema.equipmentUnits.id, productId: schema.equipmentUnits.productId }).from(schema.equipmentUnits).where(sql`${schema.equipmentUnits.id} = ${unitId}`).limit(1);
  if (!u) throw new Error("That unit is not on the list.");
  const text = note.trim().slice(0, 500);
  if (kind === "repair" && !text) throw new Error("Write what was repaired.");
  const day = onDay && /^\d{4}-\d{2}-\d{2}$/.test(onDay) && onDay <= todayISO() ? onDay : todayISO();
  // Admin idea #4: the item's cleaning steps (careChecklists); with careChecklistRequired on, every step must be ticked
  let steps: string[] | undefined;
  if (kind === "cleaned") {
    const st = await loadCareSettings();
    const list = st ? (await import("@/lib/care-checklist-parse")).checklistFor(st, u.productId) : [];
    if (list.length) {
      const done = list.filter((x) => (stepsDone ?? []).includes(x));
      if (st?.careChecklistRequired === true && done.length < list.length) throw new Error(`Tick every cleaning step first: ${list.filter((x) => !done.includes(x)).join(", ")}.`);
      steps = done;
    }
  }
  await db.insert(schema.auditLog).values({ userId, action: `unit.care_${kind}`, entityType: "unit", entityId: String(unitId), after: steps ? { kind, note: text, day, steps } : { kind, note: text, day } });
}

export type CareState = {
  unitId: number;
  lastCleaned: string | null;
  lastInspected: string | null;
  rentalsSince: number;
  nextDue: string | null;
  due: boolean;
  dueWhy: string[];
  repairs: { day: string; note: string }[];
};

/** The care state of these units today (New York day). */
export async function careStates(units: { id: number; createdAt: Date }[], rules: CareRules, today = todayISO()): Promise<Map<number, CareState>> {
  const out = new Map<number, CareState>();
  if (!units.length) return out;
  const ids = sql.join(units.map((u) => sql`${String(u.id)}`), sql`, `);
  const rows = (await db.execute(sql`SELECT entity_id, action, after, (created_at AT TIME ZONE ${TZ})::date::text AS at_day FROM audit_log WHERE entity_type = 'unit' AND action LIKE 'unit.care_%' AND entity_id IN (${ids}) ORDER BY created_at, id`)).rows as { entity_id: string; action: string; after: unknown; at_day: string }[];
  for (const u of units) {
    const mine = rows.filter((r) => Number(r.entity_id) === u.id).map((r) => {
      const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after) as { kind?: string; note?: string; day?: string } | null;
      return { kind: (a?.kind ?? r.action.replace("unit.care_", "")) as CareKind, note: a?.note ?? "", day: a?.day ?? r.at_day };
    });
    const last = (k: CareKind) => mine.filter((m) => m.kind === k).map((m) => m.day).sort().at(-1) ?? null;
    const lastInspected = last("inspected");
    const from = lastInspected ?? new Date(u.createdAt).toLocaleDateString("en-CA", { timeZone: TZ });
    const [{ n }] = (await db.execute(sql`SELECT COUNT(DISTINCT order_id)::int AS n FROM unit_bookings WHERE unit_id = ${u.id} AND day > ${from}::date AND day <= ${today}::date`)).rows as { n: number }[];
    const rentalsSince = Number(n ?? 0);
    const nextDue = rules.everyDays ? addDays(from, rules.everyDays) : null;
    const dueWhy: string[] = [];
    if (rules.on && rules.everyRentals && rentalsSince >= rules.everyRentals) dueWhy.push(`${rentalsSince} rentals since the last inspection`);
    if (rules.on && nextDue && today >= nextDue) dueWhy.push(`inspection was due ${nextDue}`);
    out.set(u.id, { unitId: u.id, lastCleaned: last("cleaned"), lastInspected, rentalsSince, nextDue, due: dueWhy.length > 0, dueWhy, repairs: mine.filter((m) => m.kind === "repair").map((m) => ({ day: m.day, note: m.note })) });
  }
  return out;
}

/** Units whose inspection is overdue, for the booking block (empty unless the reminders and the block are both on). */
export async function overdueUnitIds(rules: CareRules, st?: Record<string, unknown>): Promise<Set<number>> {
  const units = await db.select({ id: schema.equipmentUnits.id, createdAt: schema.equipmentUnits.createdAt, productId: schema.equipmentUnits.productId }).from(schema.equipmentUnits);
  // deep check addendum: the Owner's option rules can turn the block on or off for an item or a category
  const hasRules = Boolean(st && typeof st.optionRules === "string" && st.optionRules.trim() && st.optionRules.trim() !== "[]");
  if (!hasRules || !st) {
    if (!rules.block) return new Set();
    const s = await careStates(units, rules);
    return new Set([...s.values()].filter((x) => x.due).map((x) => x.unitId));
  }
  const so = await import("@/lib/setting-options");
  const out = new Set<number>();
  const byProduct = new Map<number, typeof units>();
  for (const u of units) byProduct.set(u.productId, [...(byProduct.get(u.productId) ?? []), u]);
  for (const [productId, list] of byProduct) {
    const r = careRules(so.applyOptionRules(st, { channel: "admin", productIds: [productId], categoryIds: await so.categoriesOf([productId]) }));
    if (!r.block) continue;
    for (const x of (await careStates(list, r)).values()) if (x.due) out.add(x.unitId);
  }
  return out;
}

/**
 * New plan WF-5-12 (Website-First p.6, Dec 3, 2026): with the switch inspectOnReturnOn on, a unit whose rental was picked
 * up waits for "Inspected" (recorded with name and time) before it is assigned to a new booking. Only pickups after the
 * switch was turned on count, so turning it on never blocks the whole fleet. Returns each waiting unit and when it came back.
 */
export async function awaitingInspection(): Promise<Map<number, Date>> {
  return awaitingCare("inspectOnReturnOn", "unit.care_inspected");
}

/**
 * Admin idea #4 (Dec 4, 2026): with the switch cleanOnReturnOn on, a picked-up unit waits for "Cleaned" before it is
 * given to a new booking, the same way as awaitingInspection. Off (the default) = as today.
 */
export async function awaitingCleaning(): Promise<Map<number, Date>> {
  return awaitingCare("cleanOnReturnOn", "unit.care_cleaned");
}

async function awaitingCare(switchKey: "inspectOnReturnOn" | "cleanOnReturnOn", action: "unit.care_inspected" | "unit.care_cleaned"): Promise<Map<number, Date>> {
  const out = new Map<number, Date>();
  const on = (await db.execute(sql`SELECT updated_at FROM app_settings WHERE key = ${switchKey} AND value IN ('true'::jsonb, '"true"'::jsonb) LIMIT 1`)).rows[0] as { updated_at?: Date | string } | undefined;
  if (!on?.updated_at) return out;
  const since = new Date(on.updated_at);
  const rows = (await db.execute(sql`
    SELECT ub.unit_id AS unit_id, max(coalesce(h.at, o.updated_at)) AS back_at
    FROM unit_bookings ub
    JOIN orders o ON o.id = ub.order_id
    LEFT JOIN LATERAL (SELECT max(at) AS at FROM order_status_history WHERE order_id = o.id AND to_status = 'PICKED_UP') h ON true
    WHERE o.status = 'PICKED_UP'
    GROUP BY 1`)).rows as { unit_id: number; back_at: Date | string }[];
  if (!rows.length) return out;
  const checked = new Map(((await db.execute(sql`SELECT entity_id, max(created_at) AS at FROM audit_log WHERE entity_type = 'unit' AND action = ${action} GROUP BY 1`)).rows as { entity_id: string; at: Date | string }[]).map((r) => [Number(r.entity_id), new Date(r.at)]));
  for (const r of rows) {
    const back = new Date(r.back_at);
    if (back < since) continue;
    const last = checked.get(Number(r.unit_id));
    if (!last || last < back) out.set(Number(r.unit_id), back);
  }
  return out;
}

/** The Books expenses entered for an item (repairs, parts), newest first. */
export async function itemExpenses(productId: number) {
  return (await db.execute(sql`SELECT entry_date::text AS day, party, amount_cents FROM book_entries WHERE kind = 'expense' AND product_id = ${productId} ORDER BY entry_date DESC, id DESC LIMIT 50`)).rows as { day: string; party: string | null; amount_cents: number }[];
}
