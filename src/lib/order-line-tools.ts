import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin), each behind its own switch (Off = today):
 * - A301 serviceToItemOn: make a Catalog item from a custom (service) line. The new item starts turned off in Catalog
 *   (never on the website until the Owner turns it on there); the order and its line are not changed. Owner only.
 * - A303 pullOnlyOn: extra things to bring that are not charged (a cooler, extension cords). Listed on the order page
 *   and on the pull sheet; never on the invoice, receipt or total. Staff only.
 * - A304 (remove a line from the invoice but keep it on the order) is met by A303 for things to bring; hiding a CHARGED
 *   line from the invoice would make the invoice not add up, so it is not built: a question for Abraham.
 */
type St = Record<string, unknown> | null | undefined;
export const serviceToItemOn = (st: St) => st?.serviceToItemOn === true;
export const pullOnlyOn = (st: St) => st?.pullOnlyOn === true;

export class LineToolError extends Error {}
type Who = { userId: number | null; role: string };

/** A301. record: auditLog "catalog.item_from_line". Returns the new (turned off) Catalog item's id. */
export async function makeItemFromService(serviceId: number, categoryId: number, who: Who): Promise<number> {
  if (who.role !== "owner") throw new LineToolError("Only the Owner can add Catalog items.");
  const [svc] = await db.select().from(schema.orderServices).where(eq(schema.orderServices.id, serviceId)).limit(1);
  if (!svc) throw new LineToolError("That line was not found.");
  const [cat] = await db.select({ id: schema.categories.id }).from(schema.categories).where(eq(schema.categories.id, categoryId)).limit(1);
  if (!cat) throw new LineToolError("Choose a Catalog category.");
  const [p] = await db
    .insert(schema.products)
    .values({ categoryId: cat.id, name: svc.name.slice(0, 120), priceCents: Math.max(0, svc.amountCents), quantity: 1, active: false } as typeof schema.products.$inferInsert)
    .returning({ id: schema.products.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "catalog.item_from_line", entityType: "product", entityId: String(p.id), after: { fromServiceId: svc.id, orderId: svc.orderId, name: svc.name, priceCents: Math.max(0, svc.amountCents), active: false } });
  return p.id;
}

const PULL = "pull_only";

/** A303. record: auditLog "order.pull_only". */
export async function addPullOnly(orderId: number, name: unknown, qty: unknown, who: Who): Promise<number> {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!n) throw new LineToolError("Type what to bring.");
  if (/[<>]/.test(n)) throw new LineToolError("Plain words only (no < or >).");
  const q = Number(qty ?? 1);
  if (!Number.isInteger(q) || q < 1 || q > 99) throw new LineToolError("How many: a whole number from 1 to 99.");
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new LineToolError("Order not found.");
  const [row] = await db.insert(schema.staffEntries).values({ kind: PULL, orderId, userId: who.userId, data: { name: n, qty: q } }).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.pull_only", entityType: "order", entityId: String(orderId), after: { add: n, qty: q } });
  return row.id;
}

/** Taken off (status "removed"), never deleted. record: auditLog "order.pull_only". */
export async function removePullOnly(id: number, orderId: number, who: Who): Promise<boolean> {
  const r = await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(and(eq(schema.staffEntries.id, id), eq(schema.staffEntries.kind, PULL), eq(schema.staffEntries.orderId, orderId), eq(schema.staffEntries.status, "open"))).returning({ data: schema.staffEntries.data });
  if (!r.length) return false;
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.pull_only", entityType: "order", entityId: String(orderId), after: { removed: r[0].data.name } });
  return true;
}

export type PullOnly = { id: number; orderId: number; name: string; qty: number };
export async function pullOnlyFor(orderIds: number[]): Promise<PullOnly[]> {
  if (!orderIds.length) return [];
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, PULL), eq(schema.staffEntries.status, "open"), inArray(schema.staffEntries.orderId, orderIds))).orderBy(asc(schema.staffEntries.id));
  return rows.map((r) => ({ id: r.id, orderId: Number(r.orderId), name: String(r.data.name ?? ""), qty: Number(r.data.qty ?? 1) }));
}
