import { currentStaff } from "@/lib/auth";
import { bookAudit, canExportBooks, canUseBooks } from "@/lib/books";
import { todayISO } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/admin/books/month-end?month=2026-11: the accountant's month-end package (Books Spec P5-5); 404 while off. */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): Books downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  if (!s || !(await canUseBooks(s)) || !(await canExportBooks(s))) return new Response("Not allowed", { status: 403 });
  const Y = await import("@/lib/books-year-end");
  if (!(await Y.monthEndOn())) return new Response("The month-end package is turned off (Books Options).", { status: 404 });
  const asked = new URL(req.url).searchParams.get("month") ?? "";
  const t = todayISO();
  const last = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : last;
  const p = await Y.buildMonthEndPackage(month);
  await (await import("@/lib/export-audit")).logExport(s.userId, "books:month-end", { month });
  await bookAudit(s.userId, "export", "report", "month-end", { month, receipts: p.receipts, bytes: p.zip.length });
  return new Response(new Uint8Array(p.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.fileName}"`, "Cache-Control": "no-store" } });
}
