import { currentStaff } from "@/lib/auth";
import { bookAudit } from "@/lib/books";
import { BOOKS_FILES_R2_KEY, buildBooksFilesZip } from "@/lib/books-files-backup";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/admin/books/files-backup (Owner only): a zip of every Books file (receipts, bills, tax-exempt certificates)
 * with an index. ?saved=1 gives the copy the weekly backup saved in R2 (Books deep check B-14, Dec 3, 2026).
 */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): Books downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner") return new Response("Forbidden: backups are owner-only", { status: 403 });
  if (new URL(req.url).searchParams.get("saved") === "1") {
    const r = await (await import("@/lib/r2")).r2Get(BOOKS_FILES_R2_KEY).catch(() => null);
    if (!r || !r.ok) return new Response("No saved copy. Download a fresh one without ?saved=1.", { status: 404 });
    await bookAudit(s.userId, "export", "files_backup", "saved", {});
    return new Response(r.body, { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="hupup-books-files-saved.zip"', "Cache-Control": "no-store" } });
  }
  const b = await buildBooksFilesZip();
  await bookAudit(s.userId, "export", "files_backup", "download", { files: b.count, bytes: b.bytes });
  return new Response(new Uint8Array(b.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${b.fileName}"`, "Cache-Control": "no-store" } });
}
