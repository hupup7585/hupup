import { csvCell as cell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isValidISO, todayISO } from "@/lib/dates";

/** New plan A380 (Dec 3, 2026): the Dashboard chart numbers as a file (chartShareOn, Off = not found). Money viewers only. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role === "delivery") return new Response("Forbidden", { status: 403 });
  const moneyOk = staff.role === "owner" || (await (await import("@/lib/staff-perms")).can(staff as never, "action:dashboardMoney"));
  if (!moneyOk) return new Response("Forbidden", { status: 403 });
  if (!(await import("@/lib/calendar-reports")).chartShareOn((await getSettings()) as unknown as Record<string, unknown>)) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const Q = await import("@/lib/admin-queries");
  let header: string[];
  let rows: (string | number)[][];
  if (u.searchParams.get("chart") === "board") {
    const from = u.searchParams.get("from") ?? "", to = u.searchParams.get("to") ?? "";
    if (!isValidISO(from) || !isValidISO(to)) return new Response("Choose the dates", { status: 400 });
    header = ["Item", "Category", "Bookings", "Units", "Revenue"];
    rows = (await Q.leaderboard(from, to, 50)).map((b) => [b.name, b.category, b.bookings, b.units, (b.cents / 100).toFixed(2)]);
  } else {
    header = ["Week Of", "Phone", "In Person"];
    rows = (await Q.weeklyRevenue(todayISO())).map((w) => [w.week, (w.phone / 100).toFixed(2), (w.pos / 100).toFixed(2)]);
  }
  await (await import("@/lib/export-audit")).logExport(staff.userId, "chart-data", { chart: u.searchParams.get("chart") ?? "weeks" });
  return new Response([header.map(cell).join(","), ...rows.map((r) => r.map((x) => cell(String(x))).join(","))].join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hupup-chart-${u.searchParams.get("chart") === "board" ? "leaderboard" : "revenue-by-week"}.csv"`, "Cache-Control": "no-store" } });
}
