import { currentStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Payments A102/A103/A104/CR-B68 (Dec 3, 2026): a customer's statement as CSV, for staff (Owner and Secretary), only
 * while Combined Billing or Monthly Billing is On. GET /api/admin/statement?customer=<id>&month=YYYY-MM
 */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });
  if (staff.role !== "owner" && staff.role !== "secretary") return new Response("Only the Owner or the Secretary can download a statement", { status: 403 });
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const B = await import("@/lib/combined-billing");
  if (!B.combinedBillingOn(st) && !B.monthlyBillingOn(st)) return new Response("Statements are switched off", { status: 404 });
  const u = new URL(req.url);
  const id = u.searchParams.get("customer") ?? "";
  if (!/^\d{1,9}$/.test(id) || Number(id) <= 0) return new Response("Enter the customer number", { status: 400 });
  const month = B.monthlyBillingOn(st) ? u.searchParams.get("month") || null : null;
  const s = await B.customerStatement(Number(id), month);
  if (!s) return new Response("Not found", { status: 404 });
  return new Response(B.statementCsv(s), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="statement-${s.customerId}${s.month ? `-${s.month}` : ""}.csv"` } });
}
