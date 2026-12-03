import { idParam } from "@/lib/id-param";
import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * New plan WF-10-4 (Dec 3, 2026): download the order's changes record (every Edit Order change). Staff who may open
 * Orders, only while the Owner's switch amendmentPdfOn is on. Each download is in the activity log.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  const { can } = await import("@/lib/staff-perms");
  if (!(await can(s as never, "/admin/orders"))) return new Response("Forbidden", { status: 403 });
  const { getSettings } = await import("@/lib/settings");
  if (((await getSettings()) as unknown as Record<string, unknown>).amendmentPdfOn !== true) return new Response("Not found", { status: 404 });
  const id = idParam((await ctx.params).id) ?? 0;
  const { amendmentPdf } = await import("@/lib/signed-copy");
  const pdf = id ? await amendmentPdf(id) : null;
  if (!pdf) return new Response("Not found", { status: 404 });
  await db.insert(schema.auditLog).values({ userId: s.userId ?? null, action: "order.changes_downloaded", entityType: "order", entityId: String(id) });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="order-${id}-changes.pdf"`, "Cache-Control": "private, no-store" },
  });
}
