import { and, asc, eq, inArray, notInArray, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bad, isISODate, ok, staffRoute } from "@/lib/api-v1";
import { orderView } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8: GET /api/v1/staff/orders?date=YYYY-MM-DD, the orders whose delivery day is that date (not unpaid
 * holds that ran out). Read only. A Delivery login gets only orders with one of their own stops; a delivery key or
 * Delivery login gets no money.
 */
const handler = staffRoute("orders:read", async (c, req) => {
  const date = new URL(req.url).searchParams.get("date");
  if (!isISODate(date)) return bad("date must be YYYY-MM-DD");
  const own = c.staff.role === "delivery" ? or(eq(schema.orders.deliveryDriverId, c.staff.userId), eq(schema.orders.pickupDriverId, c.staff.userId)) : undefined;
  const rows = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.eventDate, date), notInArray(schema.orders.status, ["HOLD_EXPIRED"]), own))
    .orderBy(asc(schema.orders.id))
    .limit(500);
  const ids = rows.map((r) => r.id);
  const items = ids.length
    ? await db
        .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty, unitPriceCents: schema.orderItems.unitPriceCents, name: schema.products.name })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(inArray(schema.orderItems.orderId, ids))
        .orderBy(asc(schema.orderItems.id))
    : [];
  const custIds = [...new Set(rows.map((r) => r.customerId).filter((x): x is number => Boolean(x)))];
  const customers = custIds.length ? await db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.id, custIds)) : [];
  const byCust = new Map(customers.map((x) => [x.id, x]));
  return ok({
    date,
    orders: rows.map((o) => orderView(c, o, items.filter((i) => i.orderId === o.id), o.customerId ? (byCust.get(o.customerId) ?? null) : null)),
  });
});

export async function GET(req: Request) {
  return handler(req);
}
