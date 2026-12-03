import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { availDate, availabilityFor } from "@/lib/availability-info";
import { partnerAllowed, partnerFor, partnerLimitFrom } from "@/lib/partner-api";

export const dynamic = "force-dynamic";

/**
 * New plan difference 6 (switch siteApiPartnersOn, Off): partners ask "is this item free on this date?" with their
 * own key. Off: 404 "not available" (today). Answers only free or booked; read only. Documented in docs/catalog-api-v1.md.
 */
export async function GET(req: Request) {
  const s = (await getSettings()) as Record<string, unknown>;
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (s.siteApiPartnersOn !== true) return Response.json({ error: "not available" }, { status: 404, headers });
  const key = req.headers.get("x-api-key");
  if (!partnerFor(s, key)) return Response.json({ error: "key not accepted" }, { status: 401, headers });
  if (!partnerAllowed(key!, partnerLimitFrom(s))) return Response.json({ error: "too many requests this hour" }, { status: 429, headers });
  const url = new URL(req.url);
  const item = Number(url.searchParams.get("item"));
  const date = availDate(url.searchParams.get("date"));
  if (!Number.isInteger(item) || item < 1) return Response.json({ error: "item must be an item number" }, { status: 400, headers });
  if (!date) return Response.json({ error: "date must be YYYY-MM-DD, today up to a year ahead" }, { status: 400, headers });
  const [p] = await db
    .select({ id: schema.products.id, name: schema.products.name })
    .from(schema.products)
    .where(and(eq(schema.products.id, item), eq(schema.products.active, true), isNull(schema.products.trashedAt)))
    .limit(1);
  if (!p || /\bmiddletown\b/i.test(p.name) || !(await import("@/lib/website-hidden-items")).shownOnWebsite(s, p.name)) return Response.json({ error: "item not found" }, { status: 404, headers });
  return Response.json({ version: 1, item, date, status: await availabilityFor(item, date) }, { headers });
}
