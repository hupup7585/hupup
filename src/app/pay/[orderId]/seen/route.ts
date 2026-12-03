import { NextResponse } from "next/server";
import { orderIdFromParam } from "@/lib/order-path";
import { verifyPayToken } from "@/lib/rental-terms";
import { previewBot, realOpenOnly, recordRealOpen } from "@/lib/pay-link-open";

/** Deep check W-02: the payment page is really on a customer's screen (Admin "payLinkRealOpenOnly" On only). */
export async function POST(req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const id = orderIdFromParam((await params).orderId);
  let body: { t?: unknown; mode?: unknown } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {}
  const t = typeof body.t === "string" ? body.t : undefined;
  if (!Number.isInteger(id) || !verifyPayToken(id, t)) return NextResponse.json({ ok: false }, { status: 404 });
  if (!(await realOpenOnly()) || (await previewBot(req.headers.get("user-agent")))) return NextResponse.json({ ok: true, changed: false });
  const r = await recordRealOpen(id, body.mode === "card" ? "card" : "page");
  return NextResponse.json({ ok: true, changed: r.changed });
}
