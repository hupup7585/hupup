import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { bad, isISODate, ok, staffRoute } from "@/lib/api-v1";
import { stopView } from "@/lib/api-v1-views";
import { toDeliver } from "@/lib/delivery-stops";
import { isMyStop } from "@/lib/drivers";
import { stagesFor } from "@/lib/delivery-stages";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8 / ED-1: GET /api/v1/staff/deliveries?date=YYYY-MM-DD (blank = the drivers' today), the day's delivery
 * and pickup stops chosen exactly as the Deliveries screen chooses them (paid or partly paid orders; Mutze Shabbos
 * stops after midnight on the day before). A delivery caller gets only their own stops, with no money.
 */
const handler = staffRoute("deliveries:read", async (c, req) => {
  const asked = new URL(req.url).searchParams.get("date");
  if (asked !== null && asked !== "" && !isISODate(asked)) return bad("date must be YYYY-MM-DD");
  const { staffDeliveryDay, staffToday } = await import("@/lib/mutze-night");
  const st = await (await import("@/lib/settings")).getSettings();
  const cutoff = st.mutzeNightCutoff;
  const crewOn = (st as unknown as Record<string, unknown>).vehiclesOn === true;
  const day = asked && isISODate(asked) ? asked : staffToday(new Date(), cutoff);
  const nextDay = addDays(day, 1);
  const rows = await db
    .select()
    .from(schema.orders)
    .where(and(or(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "PICKED_UP"]), and(eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.paidCents, 0), isNull(schema.orders.holdExpiresAt))), or(eq(schema.orders.eventDate, day), eq(schema.orders.eventDate, nextDay), eq(schema.orders.pickupDate, day))))
    .then((all) => all.filter((o) => o.pickupDate === day || staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day));
  const stops = rows
    .flatMap((o) => {
      const out: { o: (typeof rows)[number]; stop: "delivery" | "pickup"; done: boolean }[] = [];
      if (staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day) out.push({ o, stop: "delivery", done: !toDeliver(o) });
      if (o.pickupDate === day) out.push({ o, stop: "pickup", done: o.status === "PICKED_UP" });
      return out;
    })
    // As on Deliveries: a Delivery login sees only its own stops (and, while vehiclesOn is on, the stops it helps on)
    .filter((s) => c.staff.role !== "delivery" || isMyStop(s.o, s.stop, c.staff.userId) || (crewOn && (s.stop === "delivery" ? s.o.deliveryHelperId : s.o.pickupHelperId) === c.staff.userId));
  const ids = [...new Set(stops.map((s) => s.o.id))];
  const items = ids.length
    ? await db
        .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty, name: schema.products.name })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(inArray(schema.orderItems.orderId, ids))
    : [];
  const stages = await stagesFor(ids);
  const custIds = [...new Set(stops.map((s) => s.o.customerId).filter((x): x is number => Boolean(x)))];
  const customers = custIds.length ? await db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.id, custIds)) : [];
  const byCust = new Map(customers.map((x) => [x.id, x]));
  return ok({
    date: day,
    stops: stops.map((s) => {
      const st = stages.get(`${s.o.id}-${s.stop}`);
      return stopView(c, { ...s, stage: st?.stage ?? "booked", stageAt: st?.at ?? null }, items.filter((i) => i.orderId === s.o.id), s.o.customerId ? (byCust.get(s.o.customerId) ?? null) : null);
    }),
  });
});

export async function GET(req: Request) {
  return handler(req);
}
