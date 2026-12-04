import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Main proof 3 (Dec 3, 2026; checklist A244, A245, A246, A249): more package choices, all built on the packages of CR-2
 * (packagesOn, src/lib/packages.ts). Staff only; nothing is sent to customers.
 *
 * - Optional add-ons and a service reminder (packageExtrasOn, Off by default = nothing shown), the setting packageExtras,
 *   one package a line:
 *     Party Pack: offer Ball Pit, Popcorn Machine; remind Setup
 *   When New Booking books an order with that package, its success message reminds staff to offer the add-ons and to
 *   add the service (A244, A249). Nothing is added by itself.
 * - One order's own contents (packageUnpackOn, Off by default = refused): staff turn the package on one order into its
 *   items, priced so they add up to the package's price, then change them with Edit Order as usual; the package's
 *   default contents never change (A246). Every item is reserved again with the usual locked stock check, so an item
 *   that is not free refuses the whole change and the order stays as it was.
 * - Choose one of several (packageChoices, used with packageUnpackOn), one package a line:
 *     Party Pack: Castle Bounce House | Princess Bounce House
 *   Staff swap the item for another of its choices; the new item takes the old one's price, so the total is the same
 *   (A245). The swap is reserved the same locked way.
 * Never on an order with a payment (a paid order's price and contents stay as paid).
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";
const lines = (raw: unknown) => String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);

export type PackageExtra = { offer: string[]; remind: string[] };

/** The Owner's package extras: package name (lower case) -> add-ons to offer and services to remind. */
export function parsePackageExtras(raw: unknown): { map: Map<string, PackageExtra>; problem: string | null } {
  const map = new Map<string, PackageExtra>();
  for (const [i, l] of lines(raw).entries()) {
    const m = /^(.+?):\s*(.+)$/.exec(l);
    if (!m || /[<>]/.test(l)) return { map, problem: `Line ${i + 1}: write the package, a colon, then offer and the add-ons and/or remind and the service, for example Party Pack: offer Ball Pit; remind Setup.` };
    const e: PackageExtra = { offer: [], remind: [] };
    for (const part of m[2].split(";").map((x) => x.trim()).filter(Boolean)) {
      const p = /^(offer|remind)\s+(.+)$/i.exec(part);
      if (!p) return { map, problem: `Line ${i + 1}: "${part.slice(0, 30)}" should start with offer or remind.` };
      e[p[1].toLowerCase() as "offer" | "remind"].push(...p[2].split(",").map((x) => x.trim()).filter(Boolean));
    }
    map.set(m[1].trim().toLowerCase(), e);
  }
  return { map, problem: null };
}
export const checkPackageExtras = (v: string): string | null => parsePackageExtras(v).problem;

/** Staff reminders for the items booked (switch Off = none). */
export function packageReminders(s: Record<string, unknown>, itemNames: string[]): string[] {
  if (!on(s.packageExtrasOn)) return [];
  const { map } = parsePackageExtras(s.packageExtras);
  const out: string[] = [];
  for (const n of itemNames) {
    const e = map.get(n.trim().toLowerCase());
    if (!e) continue;
    if (e.offer.length) out.push(`${n}: offer ${e.offer.join(", ")}.`);
    if (e.remind.length) out.push(`${n}: add ${e.remind.join(", ")} if the customer wants it.`);
  }
  return out;
}

/** The Owner's choices: package name (lower case) -> groups of item names (lower case) that can replace each other. */
export function parsePackageChoices(raw: unknown): { map: Map<string, string[][]>; problem: string | null } {
  const map = new Map<string, string[][]>();
  for (const [i, l] of lines(raw).entries()) {
    const m = /^(.+?):\s*(.+)$/.exec(l);
    const group = m ? m[2].split("|").map((x) => x.trim().toLowerCase()).filter(Boolean) : [];
    if (!m || group.length < 2 || /[<>]/.test(l)) return { map, problem: `Line ${i + 1}: write the package, a colon and two or more items with | between them, for example Party Pack: Castle Bounce House | Princess Bounce House.` };
    const k = m[1].trim().toLowerCase();
    map.set(k, [...(map.get(k) ?? []), group]);
  }
  return { map, problem: null };
}
export const checkPackageChoices = (v: string): string | null => parsePackageChoices(v).problem;

type Result = { ok: true; message: string } | { ok: false; message: string };

async function settings(): Promise<Record<string, unknown>> {
  return (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
}

/** Share `total` over the lines by their weights; the remainder goes to a line of quantity 1 when there is one. */
export function shareUnitPrices(ls: { productId: number; qty: number; weight: number }[], total: number): Map<number, number> {
  const w = ls.reduce((n, l) => n + l.weight * l.qty, 0);
  const out = new Map<number, number>();
  let given = 0;
  for (const l of ls) {
    const unit = w ? Math.floor((total * l.weight) / w) : Math.floor(total / Math.max(1, ls.reduce((n, x) => n + x.qty, 0)));
    out.set(l.productId, unit);
    given += unit * l.qty;
  }
  const rest = total - given;
  if (rest) {
    const one = ls.find((l) => l.qty === 1) ?? ls.reduce((a, b) => (b.qty < a.qty ? b : a));
    out.set(one.productId, out.get(one.productId)! + Math.floor(rest / one.qty));
  }
  return out;
}

/** A246: turns the package on this order into its items (priced to the package's price), for that order only. */
export async function unpackPackage(orderId: number, packageId: number, userId: number | null): Promise<Result> {
  const s = await settings();
  if (!on(s.packagesOn) || !on(s.packageUnpackOn)) return { ok: false, message: "Changing a package on one order is off. The Owner turns it on in Settings." };
  const { getOrderWithItems, editOrderItems } = await import("@/lib/services/orders");
  const full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (full.order.paidCents > 0) return { ok: false, message: "This order has a payment, so its package stays as it is." };
  const pk = full.items.filter((i) => i.productId === packageId);
  if (!pk.length) return { ok: false, message: "That package is not on this order." };
  const contents = (await (await import("@/lib/packages")).packagesInEffect(db as never))?.get(packageId);
  if (!contents?.size) return { ok: false, message: "That item is not a package." };
  if (full.items.some((i) => contents.has(i.productId))) return { ok: false, message: "An item of this package is already on the order by itself. Change it with Edit Order instead." };
  const qty = pk.reduce((n, i) => n + i.qty, 0);
  const total = pk.reduce((n, i) => n + i.qty * i.unitPriceCents, 0);
  const keep = full.items.filter((i) => i.productId !== packageId).map((i) => ({ productId: i.productId, qty: i.qty }));
  const add = [...contents].map(([productId, units]) => ({ productId, qty: units * qty }));
  const r = await editOrderItems(orderId, { items: [...keep, ...add], eventDate: full.order.eventDate, pickupDate: full.order.pickupDate, userId });
  if (!r.ok) return { ok: false, message: "message" in r && r.message ? String(r.message) : "Not changed: an item of the package is not free on those days." };
  const cat = await db.select({ id: schema.products.id, price: schema.products.priceCents }).from(schema.products).where(sql`${schema.products.id} IN (${sql.join(add.map((a) => sql`${a.productId}`), sql`, `)})`);
  const price = new Map(cat.map((c) => [c.id, c.price]));
  const units = shareUnitPrices(add.map((a) => ({ ...a, weight: price.get(a.productId) ?? 0 })), total);
  for (const [productId, unit] of units) await db.update(schema.orderItems).set({ unitPriceCents: unit }).where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.productId, productId)));
  await (await import("@/lib/services/pricing")).refreshOrderTotals(orderId);
  await db.insert(schema.auditLog).values({ userId, action: "order.package_unpacked", entityType: "order", entityId: String(orderId), before: { packageId, qty, totalCents: total }, after: { items: add, unitCents: Object.fromEntries(units) } });
  return { ok: true, message: "The package is now its items on this order, at the package's price. Change them with Edit Order." };
}

/** A245: swaps one item of a package for another of its choices on this order (unpacking it first). */
export async function swapPackageChoice(orderId: number, packageId: number, fromId: number, toId: number, userId: number | null): Promise<Result> {
  const s = await settings();
  if (!on(s.packagesOn) || !on(s.packageUnpackOn)) return { ok: false, message: "Changing a package on one order is off. The Owner turns it on in Settings." };
  const names = new Map((await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(sql`${schema.products.id} IN (${packageId}, ${fromId}, ${toId})`)).map((p) => [p.id, p.name.trim().toLowerCase()]));
  const groups = parsePackageChoices(s.packageChoices).map.get(names.get(packageId) ?? "") ?? [];
  if (!groups.some((g) => g.includes(names.get(fromId) ?? "-") && g.includes(names.get(toId) ?? "-"))) return { ok: false, message: "That swap is not one of the package's choices in Settings." };
  const { getOrderWithItems, editOrderItems } = await import("@/lib/services/orders");
  let full = await getOrderWithItems(orderId);
  if (!full) return { ok: false, message: "Order not found." };
  if (full.items.some((i) => i.productId === packageId)) {
    const u = await unpackPackage(orderId, packageId, userId);
    if (!u.ok) return u;
    full = (await getOrderWithItems(orderId))!;
  }
  if (full.order.paidCents > 0) return { ok: false, message: "This order has a payment, so its package stays as it is." };
  const from = full.items.find((i) => i.productId === fromId);
  if (!from) return { ok: false, message: "That item is not on this order." };
  if (full.items.some((i) => i.productId === toId)) return { ok: false, message: "The new choice is already on the order." };
  const items = full.items.map((i) => ({ productId: i.productId === fromId ? toId : i.productId, qty: i.qty }));
  const r = await editOrderItems(orderId, { items, eventDate: full.order.eventDate, pickupDate: full.order.pickupDate, userId });
  if (!r.ok) return { ok: false, message: "message" in r && r.message ? String(r.message) : "Not changed: the new choice is not free on those days." };
  await db.update(schema.orderItems).set({ unitPriceCents: from.unitPriceCents }).where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.productId, toId)));
  await (await import("@/lib/services/pricing")).refreshOrderTotals(orderId);
  await db.insert(schema.auditLog).values({ userId, action: "order.package_choice", entityType: "order", entityId: String(orderId), before: { productId: fromId }, after: { productId: toId, packageId } });
  return { ok: true, message: "Swapped. The price is the same." };
}
