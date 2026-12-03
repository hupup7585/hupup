import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Health check (plan step 3): the website and the database are up. Shows no data. */
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    // O20: whether the Owner turned on uptime alerts (the free scheduler reads it; a yes/no only, no data)
    const uptimeAlerts = await (await import("@/lib/settings")).getSettings().then((s) => s.uptimeAlertsOn === true, () => false);
    return Response.json({ ok: true, database: "up", uptimeAlerts }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, database: "down" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
