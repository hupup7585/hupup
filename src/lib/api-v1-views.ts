import type { ApiCaller } from "@/lib/api-v1";
import { balanceDueCents } from "@/lib/balance-due";
import { driverNotes } from "@/lib/delivery-stops";
import { orderNumber } from "@/lib/order-number";
import type { schema } from "@/lib/db";

/*
 * New plan WF-8: what /api/v1/staff sends back, field by field. Every answer is built from these lists (never a whole
 * database row), so a new column never leaks by itself. A delivery caller (ApiCaller.kind "delivery") gets no money
 * block, no item prices and the notes as drivers see them on Deliveries (new plan WF-38). Card numbers, Sola and Stripe
 * references and payment results are never sent to anyone.
 */

type Order = typeof schema.orders.$inferSelect;
type Customer = typeof schema.customers.$inferSelect;
type Item = { productId: number; name: string; qty: number; unitPriceCents?: number | null; categoryName?: string | null };

export const isDelivery = (c: ApiCaller) => c.kind === "delivery";

/** The money of one order (office keys only). */
function money(o: Order) {
  return {
    subtotalCents: o.subtotalCents,
    deliveryFeeCents: o.deliveryFeeCents,
    taxCents: o.taxCents,
    totalCents: o.totalCents,
    paidCents: o.paidCents,
    balanceDueCents: balanceDueCents(o),
  };
}

export function customerBrief(c: Pick<Customer, "id" | "name" | "phone"> | null | undefined) {
  return c ? { id: c.id, name: c.name ?? null, phone: c.phone ?? null } : null;
}

export function orderView(c: ApiCaller, o: Order, items: Item[], customer: Pick<Customer, "id" | "name" | "phone"> | null) {
  const driver = isDelivery(c);
  return {
    id: o.id,
    number: orderNumber(o.id),
    status: o.status,
    channel: o.channel,
    eventDate: o.eventDate,
    pickupDate: o.pickupDate,
    deliveryTime: o.deliveryTime ?? null,
    deliveryAddress: o.deliveryAddress ?? null,
    deliveryInfo: o.deliveryInfo ?? null,
    notes: driver ? driverNotes(o.notes) || null : (o.notes ?? null),
    deliveryDriverId: o.deliveryDriverId ?? null,
    pickupDriverId: o.pickupDriverId ?? null,
    customer: customerBrief(customer),
    items: items.map((i) => (driver ? { productId: i.productId, name: i.name, qty: i.qty } : { productId: i.productId, name: i.name, qty: i.qty, unitPriceCents: i.unitPriceCents ?? null })),
    ...(driver ? {} : { money: money(o) }),
  };
}

export function stopView(c: ApiCaller, s: { o: Order; stop: "delivery" | "pickup"; done: boolean; stage: string; stageAt: Date | null }, items: Item[], customer: Pick<Customer, "id" | "name" | "phone"> | null) {
  const driver = isDelivery(c);
  return {
    orderId: s.o.id,
    number: orderNumber(s.o.id),
    stop: s.stop,
    done: s.done,
    stage: s.stage,
    stageAt: s.stageAt ? s.stageAt.toISOString() : null,
    status: s.o.status,
    day: s.stop === "delivery" ? s.o.eventDate : s.o.pickupDate,
    deliveryTime: s.o.deliveryTime ?? null,
    address: s.o.deliveryAddress ?? null,
    deliveryInfo: s.o.deliveryInfo ?? null,
    notes: driverNotes(s.o.notes) || null,
    driverId: (s.stop === "delivery" ? s.o.deliveryDriverId : s.o.pickupDriverId) ?? null,
    customer: customerBrief(customer),
    items: items.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty })),
    ...(driver ? {} : { balanceDueCents: balanceDueCents(s.o) }),
  };
}

export function customerView(cu: Customer, orders: { id: number; status: string; eventDate: string }[]) {
  return {
    id: cu.id,
    name: cu.name ?? null,
    phone: cu.phone ?? null,
    email: cu.email ?? null,
    address: cu.address ?? null,
    customerType: cu.customerType ?? null,
    notes: cu.notes ?? null,
    smsOptOut: cu.smsOptOut,
    marketingOptIn: cu.marketingOptIn,
    createdAt: cu.createdAt.toISOString(),
    orders: orders.map((o) => ({ id: o.id, number: orderNumber(o.id), status: o.status, eventDate: o.eventDate })),
  };
}

export function quoteView(q: typeof schema.posQuoteVersions.$inferSelect) {
  // What staff typed on New Booking (src/lib/pos-quotes.ts QuoteForm): items is { productId: qty }
  const raw = (q.form as { items?: unknown })?.items;
  const items = raw && typeof raw === "object" ? Object.entries(raw as Record<string, unknown>).map(([id, n]) => ({ productId: Number(id), qty: Number(n) || 0 })).filter((i) => Number.isInteger(i.productId) && i.qty > 0) : [];
  return {
    id: q.quoteId ?? q.id,
    version: q.version,
    eventDate: q.eventDate,
    customerName: q.customerName,
    customerPhone: q.customerPhone ?? null,
    totalCents: q.totalCents ?? null,
    items,
    createdAt: q.createdAt.toISOString(),
  };
}
