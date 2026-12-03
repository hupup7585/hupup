import { currentStaff } from "@/lib/auth";
import { bookAudit } from "@/lib/books";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/admin/books/disaster-export: every Books table as CSV with a data dictionary (Books Spec P5-30). Owner only. */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): Books downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  if (!s || s.role !== "owner") return new Response("Not allowed", { status: 403 });
  const D = await import("@/lib/books-disaster-export");
  if (!(await D.disasterExportOn())) return new Response("Not found", { status: 404 });
  const p = await D.buildDisasterExport();
  await bookAudit(s.userId, "export", "report", "disaster-export", { tables: p.tables.length, bytes: p.zip.length });
  return new Response(new Uint8Array(p.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.fileName}"`, "Cache-Control": "no-store" } });
}
