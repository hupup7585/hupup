import { NextResponse } from "next/server";
import { resolveShortLink } from "@/lib/campaign-links";

export const dynamic = "force-dynamic";

/** A539: a short campaign link (hupupattractions.com/go/<code>) goes to the saved page; Off or unknown = not found. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const to = await resolveShortLink((await params).code);
  if (!to) return new NextResponse("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  return NextResponse.redirect(to, { status: 302, headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } });
}
