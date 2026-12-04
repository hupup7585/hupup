import { bad, notAvailable, ok, staffRoute } from "@/lib/api-v1";
import { isDelivery } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * Main proof CR-B138 / ED-26: GET /api/v1/staff/events?since=ISO-date-time&limit=100. The events after `since`,
 * oldest first (order created, status changed, canceled, payment status changed, delivery stage and completed,
 * inventory maintenance, lead created, consent changed), for an office app to poll; `next` is the time to ask from
 * next. No money amounts, message text or phone numbers. Office keys only. Read only: nothing is sent anywhere.
 * Answers 404 unless both apiV1On and eventFeedOn are on.
 */
const handler = staffRoute("orders:read", async (c, req) => {
  if (isDelivery(c)) return bad("office keys only", 403);
  const sp = new URL(req.url).searchParams;
  const since = new Date(sp.get("since") ?? "");
  if (Number.isNaN(since.getTime())) return bad("since must be a date and time, like 2026-12-03T00:00:00Z");
  const { eventFeed } = await import("@/lib/services/orders");
  const events = await eventFeed({ since, limit: Number(sp.get("limit") ?? 100) || 100 });
  if (!events) return notAvailable();
  return ok({ events, next: events.length ? events[events.length - 1].at : since.toISOString() });
});

export async function GET(req: Request) {
  return handler(req);
}
