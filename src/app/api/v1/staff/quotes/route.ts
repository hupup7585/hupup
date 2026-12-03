import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bad, isISODate, ok, staffRoute } from "@/lib/api-v1";
import { quoteView } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/**
 * New plan WF-8: GET /api/v1/staff/quotes?date=YYYY-MM-DD, the New Booking quotes (pos_quote_versions) for that event
 * day, newest version of each. Office keys only. Read only.
 */
const handler = staffRoute("quotes:read", async (_c, req) => {
  const date = new URL(req.url).searchParams.get("date");
  if (!isISODate(date)) return bad("date must be YYYY-MM-DD");
  const rows = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.eventDate, date)).orderBy(asc(schema.posQuoteVersions.id)).limit(1000);
  const latest = new Map<number, (typeof rows)[number]>();
  for (const r of rows) {
    const id = r.quoteId ?? r.id;
    const had = latest.get(id);
    if (!had || r.version > had.version) latest.set(id, r);
  }
  return ok({ date, quotes: [...latest.values()].map(quoteView) });
});

export async function GET(req: Request) {
  return handler(req);
}
