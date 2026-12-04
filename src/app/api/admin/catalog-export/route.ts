import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { todayISO } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** New plan A236 (Dec 3, 2026): GET the item list as a spreadsheet file (Owner only; 404 while catExportOn is Off). Logged. */
export async function GET(req: Request) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner") return new Response("Not allowed", { status: 403 });
  const M = await import("@/lib/catalog-more");
  if (!M.catExportOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Not found", { status: 404 });
  // record: logExport writes the auditLog row "report.downloaded" (catalog:items)
  await (await import("@/lib/export-audit")).logExport(s.userId, "catalog:items");
  const body = await M.inventoryCsv(new URL(req.url).origin);
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hup-up-items-${todayISO()}.csv"`, "Cache-Control": "no-store" } });
}
