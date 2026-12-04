import { csvCell as cell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isValidISO } from "@/lib/dates";

/** New plan A456 (Dec 3, 2026): the pull sheet as a spreadsheet (pullSheetOn, Off = not found). Owner and Secretary. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner" && staff.role !== "secretary") return new Response("Forbidden", { status: 403 });
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const P = await import("@/lib/pull-sheet");
  if (!P.pullSheetOn(st)) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const day = u.searchParams.get("d") ?? "";
  if (!isValidISO(day)) return new Response("Choose a day", { status: 400 });
  const driver = Number(u.searchParams.get("driver") ?? 0);
  const stops = await P.pullSheet(day, st, { driverId: driver > 0 ? driver : null, split: st.pullSplitMultiples === true });
  await (await import("@/lib/export-audit")).logExport(staff.userId, "pull-sheet", { day, rows: stops.length });
  const rows = P.sheetRows(stops);
  if (u.searchParams.get("format") === "xlsx") {
    const { XLSX_MIME, buildXlsx } = await import("@/lib/xlsx");
    return new Response(new Uint8Array(buildXlsx([{ name: "Pull Sheet", header: P.SHEET_HEADER, rows }])), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="hupup-pull-sheet-${day}.xlsx"`, "Cache-Control": "no-store" } });
  }
  return new Response([P.SHEET_HEADER.map(cell).join(","), ...rows.map((l) => l.map(cell).join(","))].join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hupup-pull-sheet-${day}.csv"`, "Cache-Control": "no-store" } });
}
