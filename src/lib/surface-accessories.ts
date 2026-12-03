import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { SURFACE_LABEL, lineMatches, nameKey, parseSurfaceRules, savedAccessories, surfaceOf, type SavedAccessory, type Surface, type SurfaceRules } from "@/lib/surface-rules";

export { SURFACES, SURFACE_LABEL, surfaceOf, surfaceStopLine, savedAccessories } from "@/lib/surface-rules";

/*
 * New plan A458 (Dec 3, 2026): surface load options. Staff pick the setup surface (grass, concrete or asphalt, indoor,
 * sand, other) on New Booking and Edit Order; the accessories the Owner's rules give for that surface (stakes on grass,
 * sandbags on concrete) are added to the order as free accessory needs: no order line, no price, no charge, nothing in
 * any customer message. They are saved in the order's event details (migration 0162's JSON; no new migration):
 *   surfaceKey: "grass", surface: "Grass", surfaceAccessories: [{ productId, name, qty }]
 * and show on the driver's stop (names and counts only). With accessoryStockCheck On (WF-16) they count against the
 * accessory's own stock on every day the order is out, and the step that adds them locks the accessory rows and checks
 * what is free first, so the last sandbags can never go to two orders.
 *
 * Switch surfaceAccessoriesOn, Off to start: nothing is picked, nothing is added, nothing changes anywhere. The customer
 * is never asked (the website question is a draft waiting for Abraham; the phone's site question is draft too).
 */

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };
const isOn = (v: unknown) => v === true || v === "true";

export type SurfaceSettings = { on: boolean; stockCheck: boolean; rules: SurfaceRules };

export async function surfaceSettings(exec: Exec = db as unknown as Exec): Promise<SurfaceSettings> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('surfaceAccessoriesOn', 'surfaceAccessoryRules', 'accessoryStockCheck')`);
  const v = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, x.value]));
  const { SETTING_DEFAULTS } = await import("@/lib/settings");
  const rules = v.has("surfaceAccessoryRules") ? v.get("surfaceAccessoryRules") : (SETTING_DEFAULTS as Record<string, unknown>).surfaceAccessoryRules;
  return { on: isOn(v.get("surfaceAccessoriesOn")), stockCheck: isOn(v.get("accessoryStockCheck")), rules: parseSurfaceRules(rules) };
}

/** A Catalog item by name (no capitals, no plural s); an active item first. */
async function findAccessory(exec: Exec, name: string): Promise<{ id: number; name: string } | null> {
  const r = await exec.execute(sql`SELECT id, name, active FROM products ORDER BY active DESC, id`);
  const k = nameKey(name);
  const hit = (r.rows as { id: number; name: string; active: boolean }[]).find((p) => nameKey(p.name) === k);
  return hit ? { id: Number(hit.id), name: hit.name.trim() } : null;
}

/** The accessory item numbers a surface would add (to lock them up front, in id order). [] while Off. */
export async function surfaceAccessoryIdsFor(exec: Exec, surface: unknown): Promise<number[]> {
  const st = await surfaceSettings(exec);
  const key = surfaceOf(surface);
  if (!st.on || !key) return [];
  const ids: number[] = [];
  for (const it of st.rules.get(key) ?? []) {
    const p = await findAccessory(exec, it.accessory);
    if (p) ids.push(p.id);
  }
  return [...new Set(ids)];
}

/** What a surface adds for these order lines: the accessories and the names not found in Catalog. */
export async function accessoriesFor(exec: Exec, rules: SurfaceRules, key: Surface, lines: { productId: number; qty: number; name: string; category: string }[]): Promise<{ added: SavedAccessory[]; missing: string[] }> {
  const by = new Map<number, SavedAccessory>();
  const missing: string[] = [];
  for (const it of rules.get(key) ?? []) {
    const p = await findAccessory(exec, it.accessory);
    if (!p) {
      missing.push(it.accessory);
      continue;
    }
    const units = it.per === null ? (lines.length ? 1 : 0) : lines.filter((l) => l.productId !== p.id && lineMatches(it.per!, l.name, l.category)).reduce((n, l) => n + l.qty, 0);
    const qty = it.qty * units;
    if (qty <= 0) continue;
    const had = by.get(p.id);
    by.set(p.id, { productId: p.id, name: p.name, qty: (had?.qty ?? 0) + qty });
  }
  return { added: [...by.values()].sort((a, b) => a.productId - b.productId), missing };
}

export type SurfaceResult = { ok: true; changed: boolean; added: SavedAccessory[]; missing: string[] } | { ok: false; message: string };

const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Inside the caller's transaction (the order is locked by the caller): set the order's surface and its accessories.
 * `surface` undefined = the surface already saved, worked out again (after its items or days changed); null or "" =
 * no surface (its accessories come off). While surfaceAccessoriesOn is Off: nothing at all ({ ok, changed: false }).
 *
 * On a refusal ({ ok: false }) the caller MUST roll its transaction back: the order's own accessories were taken off
 * first, so they never count against it.
 */
export async function applySurfaceInTx(tx: Exec, orderId: number, surface: string | null | undefined, userId: number | null = null): Promise<SurfaceResult> {
  const st = await surfaceSettings(tx);
  if (!st.on) return { ok: true, changed: false, added: [], missing: [] };
  const o = (await tx.execute(sql`SELECT event_date::text AS event_date, pickup_date::text AS pickup_date, event_details FROM orders WHERE id = ${orderId}`)).rows[0] as { event_date: string; pickup_date: string | null; event_details: unknown } | undefined;
  if (!o) return { ok: false, message: "Order not found." };
  const before = (o.event_details && typeof o.event_details === "object" ? o.event_details : {}) as Record<string, unknown>;
  const key = surface === undefined ? surfaceOf(before.surfaceKey) : surfaceOf(surface);
  if (surface === undefined && !key) return { ok: true, changed: false, added: [], missing: [] };
  if (surface && !key) return { ok: false, message: "Pick a surface from the list." };
  const lines = (
    await tx.execute(sql`SELECT oi.product_id AS product_id, oi.qty AS qty, p.name AS name, coalesce(c.name, '') AS category FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id WHERE oi.order_id = ${orderId}`)
  ).rows.map((r) => r as { product_id: number; qty: number; name: string; category: string }).map((r) => ({ productId: Number(r.product_id), qty: Number(r.qty), name: r.name, category: r.category }));
  const { added, missing } = key ? await accessoriesFor(tx, st.rules, key, lines) : { added: [], missing: [] };

  // the order's own accessories come off first, so they never count against it
  await tx.execute(sql`UPDATE orders SET event_details = coalesce(event_details, '{}'::jsonb) - 'surfaceAccessories' WHERE id = ${orderId}`);
  if (st.stockCheck && added.length) {
    const { lockStock } = await import("@/lib/stock-lock");
    await lockStock(tx, added.map((a) => a.productId)); // already held when the caller locked them up front (free)
    const { sharedUsage, freeOnDay, lastCountedDay, lastHeldDay } = await import("@/lib/availability");
    const pickup = o.pickup_date ?? o.event_date;
    for (const a of added) {
      const p = (await tx.execute(sql`SELECT name, quantity FROM products WHERE id = ${a.productId}`)).rows[0] as { name: string; quantity: number } | undefined;
      const usage = await sharedUsage(a.productId, o.event_date, pickup > o.event_date ? pickup : o.event_date, tx as never);
      const last = lastHeldDay(o.event_date, pickup);
      const through = lastCountedDay(usage, o.event_date, pickup) > last ? lastCountedDay(usage, o.event_date, pickup) : last;
      for (let d = o.event_date; d <= through; d = addDays(d, 1)) {
        const free = freeOnDay(Number(p?.quantity ?? 0), usage, a.productId, d);
        if (free < a.qty) {
          const name = (p?.name ?? a.name).trim().toLowerCase();
          return { ok: false, message: free <= 0 ? `No ${name} free on ${shortDay(d)}` : `Not enough ${name} free on ${shortDay(d)} (${free} free, ${a.qty} needed)` };
        }
      }
    }
  }
  const next: Record<string, unknown> = { ...before };
  delete next.surfaceAccessories;
  if (key) {
    next.surfaceKey = key;
    next.surface = SURFACE_LABEL[key];
    if (added.length) next.surfaceAccessories = added;
  } else {
    delete next.surfaceKey;
    if (before.surfaceKey) delete next.surface; // the surface this feature wrote; a typed Event Details surface stays
  }
  const same = JSON.stringify({ k: before.surfaceKey ?? null, a: savedAccessories(before) }) === JSON.stringify({ k: next.surfaceKey ?? null, a: savedAccessories(next) });
  await tx.execute(sql`UPDATE orders SET event_details = ${JSON.stringify(next)}::jsonb WHERE id = ${orderId}`);
  if (!same) {
    // audit: who set which surface, and the accessories before and after (no prices: there are none)
    await tx.execute(sql`INSERT INTO audit_log (user_id, action, entity_type, entity_id, before, after) VALUES (${userId}, 'order.surface_accessories', 'order', ${String(orderId)}, ${JSON.stringify({ surface: before.surfaceKey ?? null, accessories: savedAccessories(before) })}::jsonb, ${JSON.stringify({ surface: key, accessories: added, missing })}::jsonb)`);
  }
  return { ok: true, changed: !same, added, missing };
}

class Undo extends Error {
  constructor(public result: SurfaceResult) {
    super("undo");
  }
}

/**
 * On its own (the order page, or an Edit Order save that changed only the surface): lock the order, then the
 * accessories in id order, then apply. A refusal changes nothing.
 */
export async function setOrderSurface(orderId: number, surface: string | null | undefined, userId: number | null = null): Promise<SurfaceResult> {
  const st = await surfaceSettings();
  if (!st.on) return { ok: true, changed: false, added: [], missing: [] };
  try {
    return await db.transaction(async (tx) => {
      const ex = tx as unknown as Exec;
      const o = (await ex.execute(sql`SELECT event_details FROM orders WHERE id = ${orderId} FOR UPDATE`)).rows[0] as { event_details: Record<string, unknown> | null } | undefined;
      if (!o) return { ok: false as const, message: "Order not found." };
      const ids = await surfaceAccessoryIdsFor(ex, surface === undefined ? o.event_details?.surfaceKey : surface);
      if (ids.length && st.stockCheck) await (await import("@/lib/stock-lock")).lockStock(ex, ids);
      const r = await applySurfaceInTx(ex, orderId, surface, userId);
      if (!r.ok) throw new Undo(r);
      return r;
    });
  } catch (e) {
    if (e instanceof Undo) return e.result;
    throw e;
  }
}
