import { idParam } from "@/lib/id-param";
import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * New plan WF-10-3 (Dec 3, 2026): download the PDF copy of one terms acceptance. Staff who may open Orders, only while
 * the Owner's switch signedCopyPdfOn is on. Each download is in the activity log.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  const { can } = await import("@/lib/staff-perms");
  if (!(await can(s as never, "/admin/orders"))) return new Response("Forbidden", { status: 403 });
  const { getSettings } = await import("@/lib/settings");
  if (((await getSettings()) as unknown as Record<string, unknown>).signedCopyPdfOn !== true) return new Response("Not found", { status: 404 });
  const id = idParam((await ctx.params).id) ?? 0;
  const { signedCopyPdf } = await import("@/lib/signed-copy");
  const copy = id ? await signedCopyPdf(id) : null;
  if (!copy) return new Response("Not found", { status: 404 });
  await db.insert(schema.auditLog).values({ userId: s.userId ?? null, action: "order.terms_copy_downloaded", entityType: "order", entityId: String(copy.orderId), after: { acceptanceId: id } });
  return new Response(new Uint8Array(copy.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="terms-${copy.orderId}-${id}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
