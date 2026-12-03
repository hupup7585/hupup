import { NextResponse } from "next/server";
import { countVisit } from "@/lib/site-visits";

/** Deep check W-09: one count (view, call or text) from the website's small script. No cookies; nothing personal kept. */
export async function POST(req: Request) {
  let k = "";
  try {
    k = String(((await req.json()) as { k?: unknown }).k ?? "");
  } catch {}
  if (k === "signup") k = ""; // sign-ups are counted by the server itself, never from the page
  await countVisit(k);
  return new NextResponse(null, { status: 204 });
}
