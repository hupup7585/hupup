import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { orderNumber } from "@/lib/order-number";

/** New plan A403 (Dec 3, 2026): every document of one order in one file (signDocsOn, Off = not found). Owner and Secretary. */
export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner" && staff.role !== "secretary") return new Response("Forbidden", { status: 403 });
  const D = await import("@/lib/sign-docs");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!D.signDocsOn(st)) return new Response("Not found", { status: 404 });
  const { orderId } = await params;
  if (!/^\d{1,9}$/.test(orderId)) return new Response("Not found", { status: 404 });
  const docs = await D.docsForOrders([Number(orderId)]);
  await (await import("@/lib/export-audit")).logExport(staff.userId, "order-docs", { orderId: Number(orderId), count: docs.length });
  return new Response(D.bundleHtml(docs, `Hup Up Attractions, documents for Order number ${orderNumber(Number(orderId))}`, (await import("@/lib/doc-marks")).docMarksOn(st)), { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename="hupup-order-${orderNumber(Number(orderId))}-documents.html"`, "Cache-Control": "no-store" } });
}
