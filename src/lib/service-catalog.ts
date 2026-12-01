import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { parseService, ServiceError } from "@/lib/order-services";

/**
 * The Services list (Abraham, Nov 30, 2026, 10:38 PM ET): "Admin needs a Services page where the owner can add new
 * services anytime in the future (name, price for each, taxable yes/no, active on/off), edit their prices, and turn
 * them off. Every active service shows in Edit Order's Add Service list with its price."
 * A service is never deleted (turned off instead), so orders and Bookkeeping keep their history. Adding one to an order
 * copies its name, price and tax choice onto that order; a later price change never changes an order already made.
 */
export type CatalogService = typeof schema.serviceCatalog.$inferSelect;

export async function listCatalog(opts: { activeOnly?: boolean } = {}): Promise<CatalogService[]> {
  const rows = await db.select().from(schema.serviceCatalog).orderBy(asc(schema.serviceCatalog.sortOrder), asc(schema.serviceCatalog.name), asc(schema.serviceCatalog.id));
  return opts.activeOnly ? rows.filter((r) => r.active) : rows;
}

/** Name and price checked with the same rules as a service on an order (name up to 80 letters, price above $0). */
function clean(input: { name: string; price: string; taxable: boolean }) {
  const p = parseService({ name: input.name, amount: input.price, taxable: input.taxable });
  if (!p.ok) throw new ServiceError(p.message.replace(/amount/gi, (m) => (m[0] === "A" ? "Price" : "price")));
  return { name: p.value.name, priceCents: p.value.amountCents, taxable: p.value.taxable };
}

export async function addCatalogService(input: { name: string; price: string; taxable: boolean }, userId: number | null): Promise<CatalogService> {
  const v = clean(input);
  const dupe = (await listCatalog()).find((r) => r.name.trim().toLowerCase() === v.name.toLowerCase());
  if (dupe) throw new ServiceError(`${dupe.name} is already on the list${dupe.active ? "" : " (turned off): turn it on instead"}.`);
  const [row] = await db.insert(schema.serviceCatalog).values(v).returning();
  await db.insert(schema.auditLog).values({ userId, action: "service_catalog.added", entityType: "service_catalog", entityId: String(row.id), after: v });
  return row;
}

export async function updateCatalogService(id: number, input: { name: string; price: string; taxable: boolean; active: boolean }, userId: number | null): Promise<CatalogService> {
  const v = clean(input);
  const [before] = await db.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.id, id)).limit(1);
  if (!before) throw new ServiceError("Service not found.");
  const dupe = (await listCatalog()).find((r) => r.id !== id && r.name.trim().toLowerCase() === v.name.toLowerCase());
  if (dupe) throw new ServiceError(`${dupe.name} is already on the list.`);
  const [row] = await db.update(schema.serviceCatalog).set({ ...v, active: input.active, updatedAt: new Date() }).where(eq(schema.serviceCatalog.id, id)).returning();
  await db.insert(schema.auditLog).values({ userId, action: "service_catalog.changed", entityType: "service_catalog", entityId: String(id), before: { name: before.name, priceCents: before.priceCents, taxable: before.taxable, active: before.active }, after: { ...v, active: input.active } });
  return row;
}
