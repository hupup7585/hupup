import { currentStaff } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { XLSX_MIME, buildXlsx } from "@/lib/xlsx";
import { isDbId } from "@/lib/db-id";

export const dynamic = "force-dynamic";

/** Deep check A-33: everything about one customer, as an Excel file. Owner only; logged. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner") return new Response("Not allowed", { status: 403 });
  const id = Number((await params).id);
  if (!isDbId(id)) return new Response("Not found", { status: 404 });
  const sheets = await (await import("@/lib/customer-privacy")).customerSheets(id);
  if (!sheets) return new Response("Not found", { status: 404 });
  await (await import("@/lib/export-audit")).logExport(s.userId, `customer ${id}`);
  return new Response(new Uint8Array(buildXlsx(sheets)), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="hup-up-customer-${id}-${todayISO()}.xlsx"`, "Cache-Control": "no-store" } });
}
