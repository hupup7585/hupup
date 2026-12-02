import { csvCell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { reportFor, type ReportParams } from "@/lib/reports";
import { cleanFilters } from "@/lib/filter-params";
import { XLSX_MIME, buildXlsx, type Cell } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

/** GET /api/admin/export/<report>?format=xlsx|csv&q=&status=&from=&to= */
export async function GET(req: Request, ctx: { params: Promise<{ report: string }> }) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  const key = (await ctx.params).report;
  // item 71 (Dec 2, 2026): a report the Owner made on the Reports page ("custom-<id>")
  const custom = key.startsWith("custom-") ? (await import("@/lib/custom-reports")).customReportFor(key, staff.role, (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>) : null;
  const found = custom ?? reportFor(key, staff.role);
  if ("error" in found) return new Response(found.error, { status: found.status });
  const u = new URL(req.url);
  const raw: ReportParams = {};
  for (const k of ["q", "status", "from", "to"] as const) {
    const v = u.searchParams.get(k);
    if (v) raw[k] = v.slice(0, 100);
  }
  const p = cleanFilters(raw); // Extra check HD8: a bad status or date is ignored
  let sheets;
  try {
    sheets = await found.report.build(p);
  } catch (e) {
    console.error(`[export ${found.report.file}] failed:`, e);
    return new Response("This report is temporarily unavailable. Please try again later.", { status: 503 });
  }
  await (await import("@/lib/export-audit")).logExport(staff.userId, found.report.file, { ...p, format: u.searchParams.get("format") === "csv" ? "csv" : "xlsx", rows: sheets[0]?.rows.length ?? 0 }); // D23
  const stamp = (await import("@/lib/dates")).todayISO(); // New York date (deep check 0600 M36)
  if (u.searchParams.get("format") === "csv") {
    const s = sheets[0];
    const body = [s.header, ...s.rows].map((r) => r.map(csvCell).join(",")).join("\n");
    return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${found.report.file}-${stamp}.csv"` } });
  }
  return new Response(new Uint8Array(buildXlsx(sheets)), {
    headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${found.report.file}-${stamp}.xlsx"`, "Cache-Control": "no-store" },
  });
}
