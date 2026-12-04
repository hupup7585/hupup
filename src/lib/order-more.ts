import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, orders and customers, group A). Each part behind its own switch (all
 * Off = Admin exactly as today). No new table: everything is kept in staff_entries. Staff only: nothing here sends a
 * message, charges, refunds or deletes anything.
 * - A323 attention flags on orders and website inquiries (leadFlagsOn; the Owner's list leadFlagList): kind "ord_flag"
 * - A336 delivery or pickup time To Be Decided (orderTbdOn): kind "ord_tbd"
 * - A352 incomplete checkouts, read only (incompleteOrdersOn)
 * - A461 check-in after the event (autoCheckInOn lists; autoCheckInMarkOn lets the Owner mark them Picked Up)
 * - A480 linked customers (customerLinksOn): kind "ord_customer_link"
 * - A581 the customer pickup sheet (pickupSheetOn); its words for the customer are a draft (PICKUP_SHEET_DRAFT)
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const leadFlagsOn = (st: St) => on(st, "leadFlagsOn");
export const orderTbdOn = (st: St) => on(st, "orderTbdOn");
export const incompleteOrdersOn = (st: St) => on(st, "incompleteOrdersOn");
export const autoCheckInOn = (st: St) => on(st, "autoCheckInOn");
export const autoCheckInMarkOn = (st: St) => on(st, "autoCheckInOn") && on(st, "autoCheckInMarkOn");
export const customerLinksOn = (st: St) => on(st, "customerLinksOn");
export const pickupSheetOn = (st: St) => on(st, "pickupSheetOn");

export class OrderMoreError extends Error {}
type Who = { userId: number | null; role: string };
const office = (w: Who) => {
  if (w.role !== "owner" && w.role !== "secretary") throw new OrderMoreError("Not allowed.");
};
const openOf = (kind: string) => and(eq(schema.staffEntries.kind, kind), eq(schema.staffEntries.status, "open"));
const dataInt = (k: "targetId" | "orderId" | "a" | "b") => sql`(${schema.staffEntries.data}->>${sql.raw(`'${k}'`)})::int`;
const audit = (who: Who, action: string, entityType: string, id: number, before: unknown, after: unknown) =>
  db.insert(schema.auditLog).values({ userId: who.userId, action, entityType, entityId: String(id), before: before as never, after: after as never });
async function orderExists(orderId: number) {
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new OrderMoreError("Order not found.");
}

/* ------------------------------------------------------------------ A323 attention flags */
export const FLAG_COLORS = { red: "#dc2626", orange: "#ea580c", yellow: "#ca8a04", green: "#16a34a", blue: "#2563eb", purple: "#7c3aed", gray: "#6b7280" } as const;
export type FlagColor = keyof typeof FLAG_COLORS;
export type Flag = { name: string; color: FlagColor };
/** The Owner's list, one a line: "Name: color". A line without a known color is gray; repeats are left out. */
export function parseFlags(raw: unknown): Flag[] {
  const seen = new Set<string>();
  const out: Flag[] = [];
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const [n, c = ""] = line.split(":");
    const name = n.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name || /[<>]/.test(name) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const color = c.trim().toLowerCase();
    out.push({ name, color: (Object.hasOwn(FLAG_COLORS, color) ? color : "gray") as FlagColor });
  }
  return out.slice(0, 20);
}
export type FlagTarget = "order" | "inquiry";
/** Sets (or with flag "" clears) the flag. record: staff_entries "ord_flag" and auditLog "order.flag" / "inquiry.flag". */
export async function setFlag(target: FlagTarget, targetId: number, flagName: string, st: St, who: Who): Promise<boolean> {
  office(who);
  if (target === "order") await orderExists(targetId);
  else {
    const [i] = await db.select({ id: schema.websiteInquiries.id }).from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, targetId)).limit(1);
    if (!i) throw new OrderMoreError("Inquiry not found.");
  }
  const flag = flagName ? parseFlags(st?.leadFlagList).find((f) => f.name === flagName) : null;
  if (flagName && !flag) throw new OrderMoreError("Choose a flag from the list.");
  const cur = (await flagsFor(target, [targetId])).get(targetId) ?? null;
  if ((cur?.name ?? "") === (flag?.name ?? "")) return false;
  await db.update(schema.staffEntries).set({ status: "replaced", decidedBy: who.userId, decidedAt: new Date() }).where(and(openOf("ord_flag"), sql`${schema.staffEntries.data}->>'target' = ${target}`, eq(dataInt("targetId"), targetId)));
  if (flag) await db.insert(schema.staffEntries).values({ kind: "ord_flag", userId: who.userId, orderId: target === "order" ? targetId : null, data: { target, targetId, name: flag.name, color: flag.color } } as typeof schema.staffEntries.$inferInsert);
  await audit(who, `${target}.flag`, target, targetId, cur, flag);
  return true;
}
export async function flagsFor(target: FlagTarget, ids: number[]): Promise<Map<number, Flag>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ data: schema.staffEntries.data }).from(schema.staffEntries).where(and(openOf("ord_flag"), sql`${schema.staffEntries.data}->>'target' = ${target}`, inArray(dataInt("targetId"), ids)));
  return new Map(rows.map((r) => [Number(r.data.targetId), { name: String(r.data.name), color: (Object.hasOwn(FLAG_COLORS, String(r.data.color)) ? r.data.color : "gray") as FlagColor }]));
}

/* ------------------------------------------------------------------ A336 time To Be Decided */
export type Tbd = { delivery: boolean; pickup: boolean };
export async function tbdOf(orderId: number): Promise<Tbd> {
  const [r] = await db.select({ data: schema.staffEntries.data }).from(schema.staffEntries).where(and(openOf("ord_tbd"), eq(dataInt("orderId"), orderId))).limit(1);
  return { delivery: r?.data.delivery === true, pickup: r?.data.pickup === true };
}
/** record: staff_entries "ord_tbd" and auditLog "order.time_tbd". No time on the order is changed. */
export async function setTbd(orderId: number, next: Tbd, who: Who): Promise<boolean> {
  office(who);
  await orderExists(orderId);
  const cur = await tbdOf(orderId);
  if (cur.delivery === next.delivery && cur.pickup === next.pickup) return false;
  await db.update(schema.staffEntries).set({ status: "replaced" }).where(and(openOf("ord_tbd"), eq(dataInt("orderId"), orderId)));
  if (next.delivery || next.pickup) await db.insert(schema.staffEntries).values({ kind: "ord_tbd", userId: who.userId, orderId, data: { orderId, delivery: next.delivery, pickup: next.pickup } } as typeof schema.staffEntries.$inferInsert);
  await audit(who, "order.time_tbd", "order", orderId, cur, next);
  return true;
}

/* ------------------------------------------------------------------ A352 incomplete checkouts (read only) */
const ENDED_UNPAID = ["CANCELLED", "HOLD_EXPIRED"] as const;
const itemsOf = sql<string>`(SELECT string_agg(p.name || ' x' || oi.qty, ', ') FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${schema.orders.id})`;
/**
 * Website orders whose hold ran out without a payment (or are still held past their time), and phone line carts left
 * when the caller hung up (cancelled, no payment, with items), from the last `days` days, newest first. Nothing is changed.
 */
export async function incompleteCheckouts(now = new Date(), days = 30) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const ended = or(inArray(schema.orders.status, [...ENDED_UNPAID]), and(inArray(schema.orders.status, ["HOLD", "PENDING_PAYMENT"]), lte(schema.orders.holdExpiresAt, now)));
  const rows = await db
    .select({ id: schema.orders.id, channel: schema.orders.channel, status: schema.orders.status, eventDate: schema.orders.eventDate, createdAt: schema.orders.createdAt, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, name: schema.customers.name, phone: schema.customers.phone, items: itemsOf })
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(and(inArray(schema.orders.channel, ["WEB", "PHONE"]), eq(schema.orders.paidCents, 0), gte(schema.orders.createdAt, since), ended))
    .orderBy(desc(schema.orders.createdAt))
    .limit(300);
  const withItems = rows.filter((r) => r.items);
  const { CART_LEFT_EVENT } = await import("@/lib/cart-left-text");
  const texts = await db.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.event, CART_LEFT_EVENT), gte(schema.messages.createdAt, since)));
  return { website: withItems.filter((r) => r.channel === "WEB"), phone: withItems.filter((r) => r.channel === "PHONE"), cartLeftTexts: texts.length };
}

/* ------------------------------------------------------------------ A461 check-in after the event */
export const checkInDays = (st: St) => Math.min(60, Math.max(1, Math.floor(Number(st?.autoCheckInDays ?? 2)) || 2));
/** Orders still Delivered whose pickup day was more than `days` days ago (oldest first). */
export async function checkInDue(st: St, today = todayISO()) {
  const last = addDays(today, -checkInDays(st) - 1);
  return db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate, name: schema.customers.name, items: itemsOf })
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(and(eq(schema.orders.status, "DELIVERED"), lte(schema.orders.pickupDate, last)))
    .orderBy(asc(schema.orders.pickupDate), asc(schema.orders.id))
    .limit(200);
}
/**
 * Owner only, and only with both switches On: marks each listed order Picked Up with a reason in its status history.
 * Never charges and never sends anything. record: auditLog "order.auto_check_in" per order (and the status history).
 */
export async function runCheckIn(st: St, who: Who, today = todayISO()): Promise<{ done: number[]; refused: { id: number; message: string }[] }> {
  if (who.role !== "owner") throw new OrderMoreError("Only the Owner can run the check-in.");
  if (!autoCheckInMarkOn(st)) throw new OrderMoreError("Mark Returned is turned off in Settings.");
  const { setOrderStatus } = await import("@/lib/services/orders");
  const done: number[] = [];
  const refused: { id: number; message: string }[] = [];
  for (const o of await checkInDue(st, today)) {
    const r = await setOrderStatus(o.id, "PICKED_UP", {}, { reason: `Checked in after the event by Run Check-in (pickup day ${o.pickupDate}, still marked Delivered)`, userId: who.userId });
    if (!r.ok) {
      refused.push({ id: o.id, message: r.message });
      continue;
    }
    done.push(o.id);
    await audit(who, "order.auto_check_in", "order", o.id, { status: "DELIVERED" }, { status: "PICKED_UP" });
  }
  return { done, refused };
}

/* ------------------------------------------------------------------ A480 linked customers */
export const LINK_SUGGESTIONS = ["Same Family", "Same Business", "Same Organization", "Same Shul or School"] as const;
export type CustomerLink = { entryId: number; otherId: number; label: string; name: string | null; phone: string | null };
export async function linksFor(customerId: number): Promise<CustomerLink[]> {
  const rows = await db.select().from(schema.staffEntries).where(and(openOf("ord_customer_link"), or(eq(dataInt("a"), customerId), eq(dataInt("b"), customerId)))).orderBy(asc(schema.staffEntries.id));
  const others = rows.map((r) => (Number(r.data.a) === customerId ? Number(r.data.b) : Number(r.data.a)));
  const people = others.length ? await db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.id, others)) : [];
  return rows.map((r, i) => {
    const p = people.find((x) => x.id === others[i]);
    return { entryId: r.id, otherId: others[i], label: String(r.data.label ?? ""), name: p?.name ?? null, phone: p?.phone ?? null };
  });
}
/** record: staff_entries "ord_customer_link" and auditLog "customer.link" on both customers. Never merges the records. */
export async function addLink(a: number, b: number, labelRaw: unknown, who: Who): Promise<number> {
  office(who);
  if (a === b) throw new OrderMoreError("Choose a different customer.");
  const label = String(labelRaw ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!label) throw new OrderMoreError("Say how they are related, for example Same Family.");
  if (/[<>]/.test(label)) throw new OrderMoreError("Plain words only (no < or >).");
  const found = await db.select({ id: schema.customers.id }).from(schema.customers).where(inArray(schema.customers.id, [a, b]));
  if (found.length !== 2) throw new OrderMoreError("Customer not found. Check the customer number.");
  if ((await linksFor(a)).some((l) => l.otherId === b)) throw new OrderMoreError("These customers are already linked.");
  const [row] = await db.insert(schema.staffEntries).values({ kind: "ord_customer_link", userId: who.userId, data: { a, b, label } } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  for (const [x, y] of [[a, b], [b, a]]) await audit(who, "customer.link", "customer", x, null, { linkedTo: y, label });
  return row.id;
}
/** Removed from the box, kept in the history. record: auditLog "customer.link_removed". */
export async function removeLink(entryId: number, who: Who): Promise<void> {
  office(who);
  const [r] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.id, entryId), openOf("ord_customer_link"))).limit(1);
  if (!r) throw new OrderMoreError("That link was not found.");
  await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, entryId));
  for (const [x, y] of [[r.data.a, r.data.b], [r.data.b, r.data.a]]) await audit(who, "customer.link_removed", "customer", Number(x), { linkedTo: y, label: r.data.label }, null);
}

/* ------------------------------------------------------------------ A581 customer pickup sheet */
/** Draft, waits for Abraham's OK: the words printed for the customer on the pickup sheet (shown only while pickupSheetOn is On). */
export const PICKUP_SHEET_DRAFT = {
  title: "Customer Pickup Sheet",
  intro: "You are picking up these items from Hup Up Attractions and bringing them back at the return time below.",
  agree: "I received the items listed above in good condition and will bring them back on time.",
  signature: "Customer Signature",
  printedName: "Printed Name",
  date: "Date",
} as const;
export async function pickupSheet(orderId: number) {
  const [o] = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate, deliveryTime: schema.orders.deliveryTime, status: schema.orders.status, name: schema.customers.name, phone: schema.customers.phone })
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(eq(schema.orders.id, orderId))
    .limit(1);
  if (!o) return null;
  const items = await db.select({ name: schema.products.name, qty: schema.orderItems.qty }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, orderId)).orderBy(asc(schema.orderItems.id));
  return { order: o, items, tbd: await tbdOf(orderId) };
}
