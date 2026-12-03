import { asc, eq, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isDbId } from "@/lib/db-id";
import { bad, ok, staffRoute } from "@/lib/api-v1";
import { quoteView } from "@/lib/api-v1-views";

export const dynamic = "force-dynamic";

/** New plan WF-8: GET /api/v1/staff/quotes/{id}, every version of one New Booking quote. Office keys only. Read only. */
const handler = staffRoute<{ id: string }>("quotes:read", async (_c, _req, { id }) => {
  const quoteId = Number(id);
  if (!isDbId(quoteId)) return bad("quote not found", 404);
  const rows = await db
    .select()
    .from(schema.posQuoteVersions)
    .where(or(eq(schema.posQuoteVersions.id, quoteId), eq(schema.posQuoteVersions.quoteId, quoteId)))
    .orderBy(asc(schema.posQuoteVersions.version));
  const versions = rows.filter((r) => (r.quoteId ?? r.id) === quoteId);
  if (!versions.length) return bad("quote not found", 404);
  return ok({ quote: quoteView(versions[versions.length - 1]), versions: versions.map(quoteView) });
});

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handler(req, ctx);
}
