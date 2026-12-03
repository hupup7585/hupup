import { csvCell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { canAny } from "@/lib/staff-perms";
import { orderNumber } from "@/lib/order-number";
import { getSettings } from "@/lib/settings";
import { bookingsForRange, rangeDays, rangeOn, rangeSheet } from "@/lib/bookings-by-date";

export const dynamic = "force-dynamic";

/** Decided item A15 (Off by default): GET /api/admin/bookings-by-date/export?date=&to= (a single date when to is empty).
 *  The Bookings by Date page's own rule (the Owner, or staff allowed that page). Logged. */
export async function GET(req: Request) {
  const s = await currentStaff();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (s.role !== "owner" && !(await canAny(s, ["/admin/bookings-by-date"]))) return new Response("Not allowed", { status: 403 });
  if (!rangeOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Turned off in All Settings", { status: 404 });
  const u = new URL(req.url);
  const from = u.searchParams.get("date") ?? "";
  const days = rangeDays(from, u.searchParams.get("to") || from);
  if (!days) return new Response("Choose a date (and an end date on or after it).", { status: 400 });
  await (await import("@/lib/export-audit")).logExport(s.userId, "bookings-by-date");
  const sheet = rangeSheet(await bookingsForRange(days), orderNumber);
  const name = `hup-up-bookings-${days[0]}${days.length > 1 ? `-to-${days[days.length - 1]}` : ""}`;
  const body = "﻿" + [sheet.header, ...sheet.rows].map((r) => r.map(csvCell).join(",")).join("\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
}
