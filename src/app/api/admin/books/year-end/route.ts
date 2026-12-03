import { currentStaff } from "@/lib/auth";
import { bookAudit, canExportBooks, canUseBooks } from "@/lib/books";
import { todayISO } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/admin/books/year-end?year=2027: the accountant's year-end package (Books deep check B-42, Dec 3, 2026). */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): Books downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  if (!s || !(await canUseBooks(s)) || !(await canExportBooks(s))) return new Response("Not allowed", { status: 403 });
  const y = Number(new URL(req.url).searchParams.get("year"));
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : Number(todayISO().slice(0, 4)) - 1;
  const { buildYearEndPackage } = await import("@/lib/books-year-end");
  const p = await buildYearEndPackage(year);
  await bookAudit(s.userId, "export", "report", "year-end", { year, receipts: p.receipts, bytes: p.zip.length });
  return new Response(new Uint8Array(p.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.fileName}"`, "Cache-Control": "no-store" } });
}
