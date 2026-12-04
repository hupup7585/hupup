import { currentStaff } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Admin idea #12: all the business data as one Excel workbook. Owner only; switch excelBackupOn (Off). */
export async function GET(req: Request) {
  const staff = await currentStaff();
  const reauth = staff ? await (await import("@/lib/reauth")).reauthRedirect(staff, req) : null;
  if (reauth) return reauth;
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner") return new Response("Forbidden: the Excel backup is owner-only", { status: 403 });
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.excelBackupOn !== true) return new Response("The Excel backup is off (All Settings, Excel Backup of All Data).", { status: 404 });
  const { buildExcelBackup, excelBackupFileName, EXCEL_DOWNLOAD_LIMIT } = await import("@/lib/backup");
  const b = await buildExcelBackup(st.excelBackupTables);
  const name = excelBackupFileName();
  const rows = Object.values(b.counts).reduce((n, x) => n + x, 0);
  if (st.excelBackupVia === "email") {
    const { config } = await import("@/lib/config");
    const to = config.adminEmail();
    if (!to) return new Response("The Owner's email (ADMIN_EMAIL) is not set.", { status: 400 });
    const { sendEmail } = await import("@/lib/notify");
    await sendEmail(to, "Hup Up Attractions: all data as Excel", `The Excel file with all the business data (${Object.keys(b.counts).length} tables, ${rows} rows) is attached.${b.cut.length ? ` Too long for one Excel sheet, cut: ${b.cut.join(", ")}.` : ""}`, [{ filename: name, content: b.xlsx.toString("base64") }], { kind: "backup" });
    await db.insert(schema.auditLog).values({ userId: staff.userId, action: "backup.excel_emailed", entityType: "backup", entityId: "0", after: { tables: Object.keys(b.counts).length, rows } });
    return new Response(`Sent to the Owner's email: ${Object.keys(b.counts).length} tables, ${rows} rows.`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (b.xlsx.length > EXCEL_DOWNLOAD_LIMIT) return new Response("The Excel file is too big to download from the website. Choose Email in All Settings (Excel Backup: How), or fewer tables.", { status: 413 });
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "backup.excel_downloaded", entityType: "backup", entityId: "0", after: { tables: Object.keys(b.counts).length, rows } });
  return new Response(new Uint8Array(b.xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
