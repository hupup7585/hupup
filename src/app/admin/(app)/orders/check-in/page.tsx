import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { orderPath } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";
import { dualDate } from "@/lib/dual-date";
import { trustedMsg } from "@/lib/url-message";
import { runCheckInAction } from "./actions";

export const metadata = { title: "Check-in After the Event · Admin" };
export const dynamic = "force-dynamic";

/** New plan A461 (Dec 3, 2026): orders still Delivered after their pickup day. Owner only; not found while autoCheckInOn is Off. */
export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ ci?: string; cis?: string }> }) {
  await requireStaff(["owner"]);
  const L = await import("@/lib/order-more");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (!L.autoCheckInOn(st)) notFound();
  const rows = await L.checkInDue(st);
  const sp = await searchParams;
  const msg = trustedMsg(sp.ci, sp.cis);
  return (
    <div className="w-full">
      <h1 className="mb-2 text-2xl font-black sm:text-3xl">Check-in After the Event</h1>
      <p className="mb-4 text-sm text-muted">Orders still marked Delivered whose pickup day was more than {L.checkInDays(st)} days ago. Nothing is charged and nothing is sent to customers.</p>
      {msg && <p className="card mb-3 p-3 text-sm font-semibold" role="status">{msg}</p>}
      <div className="card mb-4 overflow-x-auto p-4 text-sm" data-check-in-list>
        {rows.length === 0 ? <p className="text-muted">Nothing to check in.</p> : (
          <table className="w-full min-w-[560px]">
            <thead><tr><th className="th">Order</th><th className="th">Event Day</th><th className="th">Pickup Day</th><th className="th">Customer</th><th className="th">Items</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="td"><Link className="text-navy underline" href={orderPath(o.id)}>Order number {orderNumber(o.id)}</Link></td>
                  <td className="td">{dualDate(o.eventDate, "short")}</td>
                  <td className="td">{dualDate(o.pickupDate, "short")}</td>
                  <td className="td">{o.name ?? "No name"}</td>
                  <td className="td">{o.items}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {L.autoCheckInMarkOn(st) && rows.length > 0 && (
        <form action={runCheckInAction} className="card p-4 text-sm" data-run-check-in>
          <p className="mb-2">Marks each order above Picked Up, with the reason in its status history.</p>
          <button className="btn" type="submit">Run Check-in</button>
        </form>
      )}
    </div>
  );
}
