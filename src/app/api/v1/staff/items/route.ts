import { bad, isISODate, notAvailable, ok, staffRoute } from "@/lib/api-v1";
import { isDelivery } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * Main proof CR-B49: GET /api/v1/staff/items?q=castle&date=YYYY-MM-DD. The staff item search: for each matching active
 * item, how many are owned and free that day (the same check a booking's save uses), its price (office keys only),
 * its equipment details, the accessories it needs, the alternatives when none is free, and the orders that hold it
 * that day. Read only. Answers 404 unless both apiV1On and itemSearchOn are on.
 */
const handler = staffRoute("availability:read", async (c, req) => {
  const sp = new URL(req.url).searchParams;
  const date = sp.get("date");
  if (!isISODate(date)) return bad("date must be YYYY-MM-DD");
  const { searchItems } = await import("@/lib/services/availability");
  const items = await searchItems({ q: sp.get("q") ?? "", date, withPrice: !isDelivery(c), limit: Number(sp.get("limit") ?? 20) || 20 });
  if (!items) return notAvailable();
  return ok({ date, items });
});

export async function GET(req: Request) {
  return handler(req);
}
