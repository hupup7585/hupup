import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Feature register A212 (sales items: sold, not rented; Dec 3, 2026). A sales item is a Services line (Admin >
 * Services) the customer keeps, such as a popcorn kit or cups. With the Owner's switch salesItemsOn (Off to start =
 * today) and the list salesItemSupplies ("Service name: Supply name", one per line), adding that service to an order
 * takes one unit from the supply's stock (Bookkeeping, Supplies Stock, A213: a "used" move with the order number),
 * and removing it from the order puts the unit back (a "received" move). It holds no rental stock and has no return
 * date. A name not on the list, or a supply not found, changes nothing. Off: services work exactly as today.
 */
type Exec = Pick<typeof db, "select" | "insert">;

export function salesItemsOn(s: Record<string, unknown>): boolean {
  return s.salesItemsOn === true || s.salesItemsOn === "true";
}

/** "Popcorn Kit: Popcorn Packs" per line; null when a line is wrong. Empty = []. */
export function parseSalesItems(raw: unknown): { service: string; supply: string }[] | null {
  const out: { service: string; supply: string }[] = [];
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = /^([^:]{1,80}):\s*([^:]{1,120})$/.exec(t);
    if (!m || !m[1].trim() || !m[2].trim()) return null;
    out.push({ service: m[1].trim(), supply: m[2].trim() });
  }
  return out;
}

/** The supply a service takes from, or null (switch Off, not on the list, or the list is wrong). */
export function supplyForService(s: Record<string, unknown>, serviceName: string): string | null {
  if (!salesItemsOn(s)) return null;
  const hit = (parseSalesItems(s.salesItemSupplies) ?? []).find((x) => x.service.toLowerCase() === serviceName.trim().toLowerCase());
  return hit?.supply ?? null;
}

/** Records the stock move for one sales item added ("used") or removed ("received"); returns the supply id or null. */
export async function recordSalesItemMove(exec: Exec, s: Record<string, unknown>, orderId: number, serviceName: string, kind: "used" | "received", userId: number | null): Promise<number | null> {
  const supplyName = supplyForService(s, serviceName);
  if (!supplyName) return null;
  const [supply] = await exec.select({ id: schema.bookSupplies.id, active: schema.bookSupplies.active }).from(schema.bookSupplies).where(sql`lower(${schema.bookSupplies.name}) = lower(${supplyName})`).limit(1);
  if (!supply || !supply.active) return null;
  await exec.insert(schema.bookSupplyMoves).values({ supplyId: supply.id, kind, qty: 1, orderId, reason: kind === "used" ? `Sold on order ${orderId}: ${serviceName}` : `Sale taken off order ${orderId}: ${serviceName}`, createdBy: userId });
  return supply.id;
}
