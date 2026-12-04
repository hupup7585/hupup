import { getSettings } from "@/lib/settings";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * New plan A513 (shortLinksOn, Off): our own short link, /l/<code>. Sends the visitor on only to a link the Owner saved
 * (on our own website or an approved website) and counts the click. Off, or any unknown code: page not found.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { openShortLink } = await import("@/lib/links");
  const href = await openShortLink(String(code ?? ""), (await getSettings()) as unknown as Record<string, unknown>, config.siteUrl()).catch(() => null);
  if (!href) return new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  return new Response(null, { status: 302, headers: { Location: href, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
