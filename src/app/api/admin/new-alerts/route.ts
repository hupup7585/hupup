import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * New plan A526 (browserAlertsOn, Off): GET /api/admin/new-alerts?since=<time> gives the new website orders and
 * inquiries since that time, for the browser pop-up while an Admin page is open. Owner and Secretary only; not found
 * while the switch is Off. Reads only.
 */
export async function GET(req: Request) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner" && s.role !== "secretary") return new Response("Not allowed", { status: 403 });
  const M = await import("@/lib/msg-extras");
  if (!M.browserAlertsOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Not found", { status: 404 });
  const raw = new URL(req.url).searchParams.get("since");
  const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : new Date();
  const items = await M.newSince(since);
  return Response.json({ now: new Date().toISOString(), items }, { headers: { "Cache-Control": "no-store" } });
}
