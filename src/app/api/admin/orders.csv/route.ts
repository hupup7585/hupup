import { csvCell as cell } from "@/lib/csv-cell";
import { currentStaff } from "@/lib/auth";
import { listOrders } from "@/lib/admin-queries";
import { orderNumber } from "@/lib/orders";
import { extraLineLabel } from "@/lib/second-day";
import { getSettings } from "@/lib/settings";
import { ORDERS_CSV_COLUMNS, csvColumnsOff, keepOnColumns } from "@/lib/orders-csv";

export const dynamic = "force-dynamic";

/** Audit (Dec 3, 2026): the Dashboard's filters (category, placed by, how it came in, area) while the Owner's switch is on. */
async function dashFilter(u: URL) {
  if (u.searchParams.get("dash") !== "1") return undefined;
  const df = await import("@/lib/dashboard-filters");
  if (!df.dashboardFiltersOn((await getSettings()) as unknown as Record<string, unknown>)) return undefined;
  const f = df.parseDashFilter(Object.fromEntries(u.searchParams));
  delete f.status; // the status is the list's own status filter above
  return f;
}

export async function GET(req: Request) {
  const staff = await currentStaff();
  // new plan EA-3 (reauthOn, Off): downloads ask for the password again when the last proof is too old
  const reauth = staff ? await (await import("@/lib/reauth")).reauthRedirect(staff, req) : null;
  if (reauth) return reauth;
  if (!staff) return new Response("Unauthorized", { status: 401 });
  // deep check A-03 (Dec 3, 2026): the Owner, or someone the Owner ticked for Books
  if (!(await (await import("@/lib/books")).canUseBooks(staff))) return new Response("Forbidden: the orders download is for the Owner and staff with the Books tick", { status: 403 });
  const u = new URL(req.url);
  const dash = await dashFilter(u);
  const list = await listOrders({
    q: u.searchParams.get("q") || undefined,
    status: u.searchParams.get("status") || "ALL",
    from: u.searchParams.get("from") || undefined,
    to: u.searchParams.get("to") || undefined,
    // Deep audit (Dec 1, 2026): the Placed By filter too, so the file holds exactly the orders the list shows
    placedBy: u.searchParams.get("placedBy") || undefined,
    showCancelled: u.searchParams.get("cancelled") === "1" || u.searchParams.get("archived") === "1", // Q70: the same as the list (cancelled only with Show Cancelled)
    showArchived: u.searchParams.get("archived") === "1", // CR-4: the same as the list (only while orderArchiveOn is on)
    limit: 10000,
    dash,
  });
  await (await import("@/lib/export-audit")).logExport(staff.userId, "orders.csv", { q: u.searchParams.get("q"), status: u.searchParams.get("status"), from: u.searchParams.get("from"), to: u.searchParams.get("to"), placedBy: u.searchParams.get("placedBy"), ...(dash ? { dashboardFilters: dash } : {}), rows: list.length }); // D23
  // the columns the Owner switched off on the Orders page are left out (settings plan, step 4)
  const off = csvColumnsOff((await getSettings()).ordersCsvColumnsOff);
  const header = keepOnColumns([...ORDERS_CSV_COLUMNS], off);
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): Sola said approved, not in Sola's records yet (the Owner's name for it)
  await (await import("@/lib/customer-words")).loadWords();
  const cardApprovedName = (await import("@/lib/customer-words")).word("status.CARD_APPROVED");
  const lines = list.map((o) =>
    keepOnColumns([orderNumber(o.id), o.status, o.channel, o.event_date, o.pickup_date, o.customer_name, o.customer_phone, o.delivery_address,
      // One and a half days (Abraham, Nov 28, 2026): the extra half day is its own part of the items
      Number(o.offer_discount_cents ?? 0) < 0 ? `${o.items}, ${extraLineLabel(o.offer_note)} ${(-Number(o.offer_discount_cents) / 100).toFixed(2)}` : o.items,
      ((o.total_cents ?? o.subtotal_cents) / 100).toFixed(2), (o.paid_cents / 100).toFixed(2),
      o.payment_result === "approved" ? "Paid" : o.payment_result === "declined" ? "Declined" : o.payment_result === "card_approved" ? cardApprovedName : "", // card statuses (Dec 2, 2026)
      o.payment_result_at ? new Date(o.payment_result_at).toLocaleString("en-US", { timeZone: "America/New_York", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "",
      o.card_last4 ?? "",
      o.stripe_payment_id ?? o.sola_ref_num ?? "",
      o.refunded_cents ? (o.refunded_cents >= o.paid_cents ? "Refunded" : "Partly refunded") : "",
      o.refunded_cents ? (o.refunded_cents / 100).toFixed(2) : "",
      o.notes], off),
  );
  // WB-38: the same list as an Excel file (the button shows when the Owner turns Excel downloads on)
  if (u.searchParams.get("format") === "xlsx") {
    // Admin deep audit (Dec 4, 2026): Off means off here too (before, typing the address gave the file with the switch off)
    if (!(await import("@/lib/export-buttons")).exportButtons((await getSettings()) as unknown as Record<string, unknown>).excel) return new Response("The Excel download is off (Settings).", { status: 404 });
    const { XLSX_MIME, buildXlsx } = await import("@/lib/xlsx");
    return new Response(new Uint8Array(buildXlsx([{ name: "Orders", header, rows: lines }])), {
      headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="hupup-orders.xlsx"`, "Cache-Control": "no-store" },
    });
  }
  return new Response([header.map(cell).join(","), ...lines.map((l) => l.map(cell).join(","))].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hupup-orders.csv"`,
    },
  });
}
