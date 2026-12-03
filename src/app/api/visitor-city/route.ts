import { getSettings } from "@/lib/settings";
import { cityLine, visitorCityWords } from "@/lib/site-visitor-city";

export const dynamic = "force-dynamic";

/**
 * Coverage A716/A710 (switch siteVisitorCityOn, Off): one line for this visitor from the town Vercel sends with the
 * request (x-vercel-ip-city). Nothing is saved; no cookie. Off: 404.
 */
export async function GET(req: Request) {
  const s = (await getSettings()) as Record<string, unknown>;
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  const w = visitorCityWords(s);
  if (!w) return Response.json({ line: null }, { status: 404, headers });
  let town = "";
  try {
    town = decodeURIComponent(req.headers.get("x-vercel-ip-city") ?? "");
  } catch {}
  const { getSiteContent } = await import("@/lib/site-content");
  const area = (await getSiteContent()).serviceArea;
  return Response.json({ line: cityLine(town, [area.main, ...area.also], w) }, { headers });
}
