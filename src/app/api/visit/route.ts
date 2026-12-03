import { NextResponse } from "next/server";
import { countVisit } from "@/lib/site-visits";
import { requestIp } from "@/lib/ip-allow";

/** Deep check W-09: one count (view, call or text) from the website's small script. No cookies; nothing personal kept. */
export async function POST(req: Request) {
  let k = "";
  try {
    k = String(((await req.json()) as { k?: unknown }).k ?? "");
  } catch {}
  if (k === "signup") k = ""; // sign-ups are counted by the server itself, never from the page
  await countVisit(k, { ip: requestIp(req.headers) }); // Main CR-19: per-address hourly limit (the address is never saved)
  return new NextResponse(null, { status: 204 });
}
