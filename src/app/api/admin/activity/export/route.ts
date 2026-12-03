import { csvCell } from "@/lib/csv-cell";
import { todayISO } from "@/lib/dates";
import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { activityRows, activitySheet, type ActivityFilters } from "@/lib/activity-log";
import { XLSX_MIME, buildXlsx } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

/** Deep check A-32 (Dec 3, 2026): GET /api/admin/activity/export?who=&what=&order=&from=&to=&settings=1&format=xlsx|csv.
 *  The Activity screen's own rule: the Owner, or someone the Owner ticked for Activity (Staff > Roles). Logged. */
export async function GET(req: Request) {
  const s = await currentStaff();
  // new plan EA-3 (reauthOn, Off): downloads ask for the password again when the last proof is too old
  const reauth = s ? await (await import("@/lib/reauth")).reauthRedirect(s, req) : null;
  if (reauth) return reauth;
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner" && !(await canAny(s, ["/admin/activity"]))) return new Response("Not allowed", { status: 403 });
  const u = new URL(req.url);
  const f: ActivityFilters = {};
  for (const k of ["who", "what", "from", "to", "order", "settings"] as const) {
    const v = u.searchParams.get(k);
    if (v) f[k] = v.slice(0, 100);
  }
  await (await import("@/lib/export-audit")).logExport(s.userId, "activity");
  const sheet = activitySheet(await activityRows(f, 20000));
  const name = `hup-up-activity-${todayISO()}`;
  if (u.searchParams.get("format") === "xlsx")
    return new Response(new Uint8Array(buildXlsx([sheet])), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "no-store" } });
  const body = "﻿" + [sheet.header, ...sheet.rows].map((r) => r.map(csvCell).join(",")).join("\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
}
