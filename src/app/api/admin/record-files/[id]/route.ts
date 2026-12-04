import { idParam } from "@/lib/id-param";
import { eq } from "drizzle-orm";
import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { db, schema } from "@/lib/db";
import { r2Get } from "@/lib/r2";

export const dynamic = "force-dynamic";

/** New plan A318/A477 (Dec 3, 2026): a file kept on an order or a customer. Owner and Secretary only, while recordFilesOn is on. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner" && staff.role !== "secretary") return new Response("Forbidden", { status: 403 });
  if (!(await canAny(staff, ["/admin/orders", "/admin/customers"]))) return new Response("Forbidden", { status: 403 });
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!(await import("@/lib/order-extras")).recordFilesOn(st)) return new Response("Not found", { status: 404 });
  const [f] = await db.select().from(schema.recordFiles).where(eq(schema.recordFiles.id, idParam((await params).id) ?? 0)).limit(1);
  if (!f || f.removedAt) return new Response("Not found", { status: 404 });
  const r = await r2Get(f.r2Key);
  if (!r.ok || !r.body) return new Response("File not available", { status: 502 });
  const safe = f.name.replace(/[^\w. -]/g, "_");
  return new Response(r.body, { headers: { "Content-Type": f.contentType ?? "application/octet-stream", "Content-Disposition": `attachment; filename="${safe}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" } });
}
