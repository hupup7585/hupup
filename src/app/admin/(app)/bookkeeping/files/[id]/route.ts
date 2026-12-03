import { isDbId } from "@/lib/db-id";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { canUseBooks } from "@/lib/books";

export const dynamic = "force-dynamic";

/** Receipts and tax-exempt certificates: Owner only (or a user with the bookkeeping permission). Never public. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await currentStaff();
  if (!s || !(await canUseBooks(s))) return new Response("Not allowed", { status: 403 });
  const fileId = Number((await ctx.params).id);
  if (!isDbId(fileId)) return new Response("Not found", { status: 404 }); // S36: letters or 11+ digits never reach the database
  const [f] = await db.select().from(schema.bookFiles).where(eq(schema.bookFiles.id, fileId));
  if (!f) return new Response("Not found", { status: 404 });
  if (f.sizeBytes === 0 && f.data.length === 0) return new Response("This file was removed by the Owner after review. Its record is in the Activity log.", { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } }); // Q14
  await (await import("@/lib/export-audit")).logExport(s.userId, `books:file:${f.id}`, { name: f.name }); // Website-First p9 (Books plan B1): every Books download is logged
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.contentType,
      "Content-Disposition": `inline; filename="${f.name.replace(/[^\w.\- ]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
