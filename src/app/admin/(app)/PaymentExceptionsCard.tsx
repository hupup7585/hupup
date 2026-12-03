import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { paymentDashboardNumbers } from "@/lib/payment-exceptions";

/**
 * Dashboard (Owner), Website-First specification p5: payments due, deposits received, offline payments awaiting review
 * and payment exceptions, with a link to the Payment Exceptions List. Only with paymentExceptionsOn (Off: nothing shows
 * and nothing is looked up).
 */
export default async function PaymentExceptionsCard() {
  let n: Awaited<ReturnType<typeof paymentDashboardNumbers>> = null;
  try {
    n = await paymentDashboardNumbers();
  } catch {
    return null;
  }
  if (!n) return null;
  return (
    <div className="card mb-5 p-5" data-payment-exceptions-card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">Payments</h2>
        <Link href="/admin/payments/exceptions" className="text-sm font-bold text-navy underline-offset-2 hover:underline">Payment Exceptions List →</Link>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div><div className="text-sm font-semibold text-muted">Payments Due</div><div className="text-2xl font-black">{formatMoney(n.paymentsDueCents)}</div><div className="text-xs text-muted">{n.paymentsDueCount} order{n.paymentsDueCount === 1 ? "" : "s"} with a balance</div></div>
        <div><div className="text-sm font-semibold text-muted">Deposits Received</div><div className="text-2xl font-black">{formatMoney(n.depositsReceivedCents)}</div><div className="text-xs text-muted">Last 30 days</div></div>
        <div><div className="text-sm font-semibold text-muted">Offline Payments Awaiting Review</div><div className="text-2xl font-black">{n.offlineAwaitingReview ?? "—"}</div><div className="text-xs text-muted">{n.offlineAwaitingReview === null ? "Review Mark Is Off" : "Cash, check and other"}</div></div>
        <Link href="/admin/payments/exceptions" className="hover:underline"><div className="text-sm font-semibold text-muted">Payment Exceptions</div><div className={`text-2xl font-black ${n.exceptionsCount ? "text-coral-dark" : ""}`}>{n.exceptionsCount}</div><div className="text-xs text-muted">To check →</div></Link>
      </div>
    </div>
  );
}
