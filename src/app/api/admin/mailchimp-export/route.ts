import { csvCell as cell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** New plan A540 (mailchimpExportOn, Off): the Owner's download of promotion sign-ups for a Mailchimp contact import. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  const reauth = staff ? await (await import("@/lib/reauth")).reauthRedirect(staff, req) : null;
  if (reauth) return reauth;
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner") return new Response("Forbidden: this download is for the Owner", { status: 403 });
  const M = await import("@/lib/mailchimp-export");
  if (!M.mailchimpExportOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Not found", { status: 404 });
  const rows = await M.mailchimpRows();
  await (await import("@/lib/export-audit")).logExport(staff.userId, "mailchimp", { rows: rows.length });
  return new Response([M.MAILCHIMP_HEADER.map(cell).join(","), ...rows.map((l) => l.map(cell).join(","))].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="hupup-mailchimp-contacts.csv"', "Cache-Control": "no-store" },
  });
}
