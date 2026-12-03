import { isDbId } from "@/lib/db-id";
import { getOrderWithItems } from "@/lib/services/orders";
import { hasAnyStop } from "@/lib/services/deliveries";
import { bad, ok, staffRoute } from "@/lib/api-v1";
import { orderView } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8: GET /api/v1/staff/orders/{id}, one order. Read only. A Delivery login gets it only when it has one of
 * their own stops (else 404, as if it did not exist); a delivery key or Delivery login gets no money.
 */
const handler = staffRoute<{ id: string }>("orders:read", async (c, _req, { id }) => {
  const orderId = Number(id);
  if (!isDbId(orderId)) return bad("order not found", 404);
  const full = await getOrderWithItems(orderId);
  if (!full) return bad("order not found", 404);
  if (c.staff.role === "delivery" && !hasAnyStop(full.order, c.staff.userId)) return bad("order not found", 404);
  return ok({ order: orderView(c, full.order, full.items, full.customer) });
});

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handler(req, ctx);
}
