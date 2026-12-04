import { currentStaff } from "@/lib/auth";
import { csvCell as cell } from "@/lib/csv-cell";
import { studioGate } from "../gate";
import { LIST_CSV_HEADER, filterList, fullRecordingList, listCsvRows } from "@/lib/studio/full-list";

export const dynamic = "force-dynamic";

/** The Full Recording List as CSV (opens in Google Sheets: File, Import), with the same filters as the page. */
export async function GET(req: Request) {
  const g = await studioGate(req, await currentStaff());
  if (g instanceof Response) return g;
  const p = new URL(req.url).searchParams;
  const rows = filterList(await fullRecordingList(), { q: p.get("q") ?? "", status: p.get("status") ?? "", kind: p.get("kind") ?? "", group: p.get("group") ?? "" });
  await (await import("@/lib/export-audit")).logExport(g.userId, "recording_list", { rows: rows.length });
  return new Response([LIST_CSV_HEADER.map(cell).join(","), ...listCsvRows(rows).map((l) => l.map(cell).join(","))].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="hupup-recording-list.csv"', "Cache-Control": "no-store" },
  });
}
