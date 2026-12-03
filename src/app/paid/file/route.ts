import { orderNumber } from "@/lib/orders";

/**
 * Deep check W-15: the paid order's calendar file (?f=ics) or receipt PDF (?f=pdf), only while that switch is on, only
 * for a signed link (the pay link's token) of a paid order. Nothing is shown for anything else.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("order"));
  const t = u.searchParams.get("t");
  const f = u.searchParams.get("f");
  const none = () => new Response("Not found", { status: 404 });
  const { verifyPayToken } = await import("@/lib/rental-terms");
  if (!Number.isInteger(id) || id <= 0 || !verifyPayToken(id, t) || (f !== "ics" && f !== "pdf")) return none();
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const { paidExtras, orderIcs, receiptPdf } = await import("@/lib/paid-extras");
  const x = paidExtras(s);
  if ((f === "ics" && !x.calendar) || (f === "pdf" && !x.pdf)) return none();
  const group = await (await import("@/lib/orders")).getPaymentGroup(id).catch(() => null);
  if (!group || !group.orders.some((d) => d.order.paidCents > 0)) return none();
  const { paidSummary, paidSummaryText } = await import("@/lib/paid-summary");
  const num = orderNumber(id);
  const summary = paidSummary(String(num), group.orders as never, { ...s, messageDates: "" } as never); // English dates in files
  if (f === "ics") return new Response(orderIcs(summary), { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="hup-up-order-${num}.ics"`, "cache-control": "private, no-store" } });
  const pdf = receiptPdf(paidSummaryText(summary).split("\n"));
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="hup-up-receipt-${num}.pdf"`, "cache-control": "private, no-store" } });
}
