import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { orderNumber } from "@/lib/order-number";
import { orderPath } from "@/lib/order-path";
import { inboxWhen } from "@/lib/inbox-format";
import { paymentKeyWarnings } from "@/lib/payment-keys-check";
import { groupExceptions, listPaymentExceptions, paymentExceptionsOn, windowDays } from "@/lib/payment-exceptions";

export const dynamic = "force-dynamic";

/**
 * Website-First specification p5 and p7 (Dec 3, 2026): the Payment Exceptions List, Owner only and read only. Every
 * exception from stored data (src/lib/payment-exceptions.ts), grouped by kind, newest first, linked to its order. No
 * button here moves money or deletes anything. Admin switch paymentExceptionsOn, Off by default.
 */
export default async function PaymentExceptionsPage() {
  await requireOwner("/admin/payments/exceptions");
  if (!(await paymentExceptionsOn())) {
    return (
      <div className="w-full" data-payment-exceptions-off>
        <h1 className="mb-1 text-2xl font-black sm:text-3xl">Payment Exceptions List</h1>
        <p className="text-sm text-muted">This list is switched off. Turn on Payment Exceptions List in <Link className="text-navy underline" href="/admin/config">All Settings</Link> (Payments) to see it.</p>
      </div>
    );
  }
  const groups = groupExceptions(await listPaymentExceptions());
  const keys = paymentKeyWarnings(); // names only, never a key's value
  return (
    <div className="w-full" data-payment-exceptions>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Payment Exceptions List</h1>
      <p className="mb-5 text-sm text-muted">Payments that need a look, from what is already saved here (refunds and orders as they stand; notices, charges and bank lines from the last {windowDays((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)} days). Read only: nothing is charged, refunded, voided or deleted on this page.</p>
      <p className="mb-5 flex flex-wrap gap-3 text-sm" data-payment-downloads>
        <a className="font-semibold text-navy underline" href="/api/admin/export/payment-exceptions?format=csv">Download This List (CSV)</a>
        <a className="font-semibold text-navy underline" href="/api/admin/export/balances?format=csv">Download Outstanding Balances (CSV)</a>
        <Link className="font-semibold text-navy underline" href="/admin/payments/more">More Payment Tools</Link>
      </p>
      {keys.length > 0 && (
        <div className="card mb-5 p-5" data-payment-key-warnings>
          <h2 className="mb-3 text-lg font-bold">Payment Keys ({keys.length})</h2>
          <ul className="list-disc pl-5 text-sm">{keys.map((k) => <li key={k.key}><span className="font-mono">{k.key}</span>: {k.problem}</li>)}</ul>
        </div>
      )}
      {groups.length === 0 && <p className="card p-5 text-center text-muted" data-no-exceptions>No payment exceptions.</p>}
      {groups.map((g) => (
        <div key={g.kind} className="card mb-5 overflow-x-auto p-5" data-exception-kind={g.kind}>
          <h2 className="mb-3 text-lg font-bold">{g.label} ({g.rows.length})</h2>
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr><th className="th">When</th><th className="th">Order</th><th className="th">Amount</th><th className="th">Reference</th><th className="th">What Happened</th></tr>
            </thead>
            <tbody>
              {g.rows.map((r, i) => (
                <tr key={`${g.kind}-${r.orderId ?? ""}-${r.ref ?? ""}-${i}`}>
                  <td className="td whitespace-nowrap">{inboxWhen(r.at)}</td>
                  <td className="td whitespace-nowrap">{r.orderId !== null ? <Link className="font-bold text-navy underline" href={orderPath(r.orderId)}>Order Number {orderNumber(r.orderId)}</Link> : "—"}</td>
                  <td className="td whitespace-nowrap">{r.amountCents !== null ? formatMoney(r.amountCents) : "—"}</td>
                  <td className="td break-all">{r.ref ?? "—"}</td>
                  <td className="td">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
