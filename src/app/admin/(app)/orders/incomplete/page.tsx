import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { orderPath } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";
import { dualDate, dualDateTime } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";

export const metadata = { title: "Incomplete Checkouts · Admin" };
export const dynamic = "force-dynamic";

/** New plan A352 (Dec 3, 2026): checkouts started but not finished, last 30 days. Read only. Not found while incompleteOrdersOn is Off. */
export default async function IncompletePage() {
  await requireStaff(["owner", "secretary"]);
  const L = await import("@/lib/order-more");
  if (!L.incompleteOrdersOn((await getSettings()) as unknown as Record<string, unknown>)) notFound();
  const r = await L.incompleteCheckouts();
  const list = (title: string, rows: typeof r.website, key: string) => (
    <section className="card mb-4 overflow-x-auto p-4 text-sm" data-incomplete={key}>
      <h2 className="mb-2 text-lg font-extrabold">{title} ({rows.length})</h2>
      {rows.length === 0 ? <p className="text-muted">None.</p> : (
        <table className="w-full min-w-[640px]">
          <thead><tr><th className="th">Order</th><th className="th">Started</th><th className="th">Event Day</th><th className="th">Customer</th><th className="th">Items</th><th className="th">Total</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className="td"><Link className="text-navy underline" href={orderPath(o.id)}>Order number {orderNumber(o.id)}</Link></td>
                <td className="td">{dualDateTime(o.createdAt)}</td>
                <td className="td">{dualDate(o.eventDate, "short")}</td>
                <td className="td">{o.name ?? "No name"}{o.phone ? <div className="text-xs text-muted">{formatPhone(o.phone)}</div> : null}</td>
                <td className="td">{o.items}</td>
                <td className="td">{formatMoney(o.totalCents ?? o.subtotalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
  return (
    <div className="w-full">
      <h1 className="mb-2 text-2xl font-black sm:text-3xl">Incomplete Checkouts</h1>
      <p className="mb-4 text-sm text-muted">Checkouts started in the last 30 days but not finished: no payment, and the hold ran out or the caller hung up. Read only: nothing here is sent or changed. Call the customer if it helps.</p>
      {list("Website Checkouts Not Paid", r.website, "website")}
      {list("Phone Line Carts Left", r.phone, "phone")}
      <p className="text-sm text-muted">Texts sent after a phone cart was left, in the same 30 days: {r.cartLeftTexts}.</p>
    </div>
  );
}
