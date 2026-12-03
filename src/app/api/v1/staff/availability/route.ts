import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { bad, isISODate, ok, staffRoute } from "@/lib/api-v1";
import { isDelivery } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8 / CA-1: GET /api/v1/staff/availability?itemId=N&date=YYYY-MM-DD. How many of one item are free on that
 * day, from the same check a booking's save uses (checkBookable: shared stock, laser pools, packages, accessories and
 * cleaning days as the Owner set them), and for office keys the same one-item price New Booking shows (quoteBooking).
 * Read only: nothing is held or saved. Never a separate inventory count (ED-1).
 */
const handler = staffRoute("availability:read", async (c, req) => {
  const sp = new URL(req.url).searchParams;
  const itemId = Number(sp.get("itemId"));
  const date = sp.get("date");
  if (!isDbId(itemId)) return bad("itemId must be an item number");
  if (!isISODate(date)) return bad("date must be YYYY-MM-DD");
  const [p] = await db
    .select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity, active: schema.products.active })
    .from(schema.products)
    .where(and(eq(schema.products.id, itemId), isNull(schema.products.trashedAt)))
    .limit(1);
  if (!p) return bad("item not found", 404);
  const { checkBookable, pickupDateFor } = await import("@/lib/services/availability");
  const { getSettings } = await import("@/lib/settings");
  const pickupDate = pickupDateFor(date, await getSettings());
  const available = Math.max(0, await checkBookable(p.id, p.quantity, date, db, pickupDate));
  let price: { unitPriceCents: number | null; itemsCents: number } | undefined;
  if (!isDelivery(c)) {
    const q = await (await import("@/lib/services/pricing")).quoteBooking({ items: [{ productId: p.id, qty: 1 }], eventDate: date, thuSun: false, phone: null, address: null });
    price = { unitPriceCents: q.lines?.[0]?.unitPriceCents ?? null, itemsCents: q.itemsCents };
  }
  return ok({ itemId: p.id, name: p.name, active: p.active, date, pickupDate, owned: p.quantity, available, ...(price ? { price } : {}) });
});

export async function GET(req: Request) {
  return handler(req);
}
