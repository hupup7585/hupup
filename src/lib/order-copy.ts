import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { orderNumber } from "@/lib/order-number";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin), each behind its own Admin switch (Off = today):
 * - A293 / CR-B52 Duplicate Order (orderDuplicateOn): New Booking opens filled from an old order, with staff choosing
 *   which parts to copy (items, customer, address, notes). A NEW booking: no date, no payment, no Terms, nothing sent; the
 *   old order is only read.
 * - A294 order templates (orderTemplatesOn): a named set of items saved once and loaded on New Booking.
 */
type St = Record<string, unknown> | null | undefined;
export const orderDuplicateOn = (st: St) => st?.orderDuplicateOn === true;
export const orderTemplatesOn = (st: St) => st?.orderTemplatesOn === true;

export const COPY_PARTS = [
  ["items", "Items"],
  ["customer", "Customer (Name, Phone, Email)"],
  ["address", "Delivery Address"],
  ["notes", "Notes"],
] as const;
export type CopyPart = (typeof COPY_PARTS)[number][0];

export function parseParts(raw: string | undefined | null): CopyPart[] {
  const known = new Set<string>(COPY_PARTS.map(([k]) => k));
  const got = String(raw ?? "").split(",").map((s) => s.trim()).filter((s) => known.has(s)) as CopyPart[];
  return got.length ? [...new Set(got)] : COPY_PARTS.map(([k]) => k);
}

/** What New Booking starts with (the same fields a saved quote fills). The date is always left empty. */
export type CopySeed = { from: { kind: "order" | "template" | "package"; id: number; label: string }; items: Record<string, number>; name: string; phone: string; email: string; address: string; notes: string };

export async function copyPrefill(orderId: number, parts: CopyPart[]): Promise<CopySeed | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const want = new Set(parts);
  const items: Record<string, number> = {};
  if (want.has("items")) {
    const lines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    for (const l of lines) items[l.productId] = Math.min(99, (items[l.productId] ?? 0) + l.qty);
  }
  const [c] = want.has("customer") && o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const phone = want.has("customer") ? (o.textPhone || c?.phone || "") : "";
  return {
    from: { kind: "order", id: o.id, label: `Order number ${orderNumber(o.id)}` },
    items,
    name: c?.name ?? "",
    phone: phone ? formatPhone(phone) : "",
    email: c?.email ?? "",
    address: want.has("address") ? (o.deliveryAddress ?? "") : "",
    notes: want.has("notes") ? (o.notes ?? "") : "",
  };
}

export class TemplateError extends Error {}

/** A294: save a template. record: auditLog "order_template.save". */
export async function saveTemplate(name: string, rawItems: Record<string, unknown>, notes: string, userId: number | null): Promise<number> {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!n) throw new TemplateError("Give the template a name.");
  const items: Record<string, number> = {};
  for (const [id, v] of Object.entries(rawItems ?? {})) {
    const q = Number(v);
    if (!/^\d{1,9}$/.test(id) || !Number.isInteger(q) || q < 1) continue;
    items[id] = Math.min(99, q);
  }
  if (!Object.keys(items).length) throw new TemplateError("Add at least one item.");
  const [row] = await db.insert(schema.orderTemplates).values({ name: n, items, notes: String(notes ?? "").trim().slice(0, 1000) || null, createdBy: userId }).returning({ id: schema.orderTemplates.id });
  await db.insert(schema.auditLog).values({ userId, action: "order_template.save", entityType: "order_template", entityId: String(row.id), after: { name: n, items } });
  return row.id;
}

/** Taken off the list (removed_at), never deleted. record: auditLog "order_template.remove". */
export async function removeTemplate(id: number, userId: number | null): Promise<boolean> {
  const r = await db.update(schema.orderTemplates).set({ removedAt: new Date() }).where(and(eq(schema.orderTemplates.id, id), isNull(schema.orderTemplates.removedAt))).returning({ id: schema.orderTemplates.id });
  if (!r.length) return false;
  await db.insert(schema.auditLog).values({ userId, action: "order_template.remove", entityType: "order_template", entityId: String(id) });
  return true;
}

export async function listTemplates() {
  return db.select().from(schema.orderTemplates).where(isNull(schema.orderTemplates.removedAt)).orderBy(asc(schema.orderTemplates.name));
}

export async function templatePrefill(id: number): Promise<CopySeed | null> {
  const [t] = await db.select().from(schema.orderTemplates).where(and(eq(schema.orderTemplates.id, id), isNull(schema.orderTemplates.removedAt))).limit(1);
  if (!t) return null;
  return { from: { kind: "template", id: t.id, label: t.name }, items: t.items ?? {}, name: "", phone: "", email: "", address: "", notes: t.notes ?? "" };
}

/** New plan A250 (packageLinkOn, Off): a New Booking link that fills in one package, /admin/pos?package=<item number>. */
export const packageLinkOn = (st: Record<string, unknown> | null | undefined) => st?.packageLinkOn === true;
export async function packagePrefill(productId: number, packageContents: unknown): Promise<CopySeed | null> {
  const { parsePackageContents } = await import("@/lib/package-contents");
  if (!parsePackageContents(packageContents).has(productId)) return null; // only an item set up as a package
  const [p] = await db.select({ id: schema.products.id, name: schema.products.name, active: schema.products.active }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  if (!p || !p.active) return null;
  return { from: { kind: "package", id: p.id, label: p.name }, items: { [String(p.id)]: 1 }, name: "", phone: "", email: "", address: "", notes: "" };
}
/** The New Booking link for a package (staff only). */
export const packageLink = (productId: number) => `/admin/pos?package=${productId}`;
