import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { dualDate } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { orderPath } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";

export const metadata = { title: "Sales Reps · Admin" };
export const dynamic = "force-dynamic";

/** New plan A313 / A634 (Dec 3, 2026): each sales rep's upcoming orders and open leads. Not found while salesRepsOn is Off. */
export default async function SalesRepsPage() {
  await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/sales-reps");
  if (!L.salesRepsOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  const board = await L.repBoard();
  return (
    <div className="w-full">
      <h1 className="mb-4 text-2xl font-black sm:text-3xl">Sales Reps</h1>
      <p className="mb-4 text-sm text-muted">Upcoming orders each rep owns (chosen on the order page) and the website inquiries assigned to them that are still open.</p>
      <div className="grid gap-4 md:grid-cols-2" data-sales-reps>
        {board.map((r) => (
          <section key={r.id} className="card p-4 text-sm" data-sales-rep={r.id}>
            <h2 className="text-lg font-extrabold">{r.name}</h2>
            <p className="text-muted">{r.orders.length} upcoming order{r.orders.length === 1 ? "" : "s"}, {formatMoney(r.totalCents)} · {r.leads.length} open lead{r.leads.length === 1 ? "" : "s"}</p>
            {r.orders.length > 0 && (
              <ul className="mt-2">
                {r.orders.slice(0, 25).map((o) => (
                  <li key={o.id}><Link className="text-navy underline" href={orderPath(o.id)}>Order number {orderNumber(o.id)}</Link>, {dualDate(o.eventDate)}</li>
                ))}
              </ul>
            )}
            {r.leads.length > 0 && (
              <>
                <h3 className="mt-3 font-bold">Leads</h3>
                <ul>
                  {r.leads.slice(0, 25).map((l) => (
                    <li key={l.id}><Link className="text-navy underline" href={`/admin/inquiries#inquiry-${l.id}`}>{l.name}</Link>{l.eventDate ? `, ${dualDate(l.eventDate)}` : ""}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
