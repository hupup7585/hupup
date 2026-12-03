import { NextResponse } from "next/server";
import { countVisit } from "@/lib/site-visits";
import { requestIp } from "@/lib/ip-allow";

/** Deep check W-09: one count (view, call or text) from the website's small script. No cookies; nothing personal kept. */
export async function POST(req: Request) {
  let k = "";
  let p: unknown = "";
  try {
    const b = (await req.json()) as { k?: unknown; p?: unknown };
    k = String(b.k ?? "");
    p = b.p;
  } catch {}
  // Coverage A492/A383 (switch siteVisitDetailOn, Off): a page or a tapped link, counted by where it goes only
  if (k === "page" || k === "click") {
    await (await import("@/lib/site-visits")).countVisitDetail(k, p, { ip: requestIp(req.headers) });
    return new NextResponse(null, { status: 204 });
  }
  if (k === "signup") k = ""; // sign-ups are counted by the server itself, never from the page
  await countVisit(k, { ip: requestIp(req.headers) }); // Main CR-19: per-address hourly limit (the address is never saved)
  return new NextResponse(null, { status: 204 });
}
