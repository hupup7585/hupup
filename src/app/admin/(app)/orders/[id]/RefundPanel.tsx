"use client";

import { useState, useTransition } from "react";
import { refundPaymentAction } from "./stripe-actions";
import { REFUND_BALANCE_LABEL, REFUND_BALANCE_MODES, type RefundBalanceMode } from "@/lib/balance-due";

type Refund = { id: number; when: string; amount: string; by: string; balance: string; result: string; refundId: string | null; error: string | null };
type Payment = { key: string; kind: "card" | "cash" | "check"; provider: "stripe" | "sola" | null; last4: string | null; leftCents: number; label: string };

/**
 * REFUND ANYTIME, ANY AMOUNT (Hark for Abraham, Nov 30, 2026, 10:50 PM ET). On every order with money on it, in any
 * status: pick the payment, type the amount (never filled in) and the reason, then a confirm screen with the order
 * number, the amount and the card ending (or Cash / Check) before anything is sent. A card payment is refunded through
 * Sola or Stripe to that card; cash and check are recorded. Owner, and a Secretary the Owner allowed.
 */
export default function RefundPanel(props: { orderId: number; orderNo: string; payments: Payment[]; status: string | null; ready: boolean; notReadyReason: string | null; refunds: Refund[]; staysBooked?: boolean }) {
  const [key, setKey] = useState(props.payments.length === 1 ? props.payments[0].key : "");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [ask, setAsk] = useState<{ cents: number; pay: Payment } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  // Decision 88 / D17 (Abraham, Nov 30, 2026, 9:14 PM ET): on a booking that stays booked, the refund is final (the
  // default, as before) or added back to the balance due, so Charge card now collects it again
  const [mode, setMode] = useState<RefundBalanceMode>("final");
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100);
  const pay = props.payments.find((p) => p.key === key) ?? null;
  const cardBlocked = (p: Payment | null) => Boolean(p && p.kind === "card" && !props.ready);
  const next = () => {
    if (!pay) return setMsg({ ok: false, message: "Choose the payment to refund." });
    if (!(cents >= 1) || !Number.isFinite(cents)) return setMsg({ ok: false, message: "Enter the amount to refund (at least $0.01)." });
    if (cents > pay.leftCents) return setMsg({ ok: false, message: `At most ${money(pay.leftCents)} can be refunded on this payment.` });
    if (!reason.trim()) return setMsg({ ok: false, message: "Write the reason for the refund." });
    setMsg(null);
    setAsk({ cents, pay });
  };
  const to = (p: Payment) => (p.kind === "card" ? `to the card ending ${p.last4 ?? "(not known)"} (${p.provider === "stripe" ? "Stripe" : "Sola"})` : `in ${p.kind}`);
  return (
    <div className="card p-5" data-refund-panel>
      <h2 className="mb-1 font-bold">Refund</h2>
      {props.status && <p className="mb-2 text-sm font-bold text-coral-dark">{props.status}</p>}
      {props.payments.length ? (
        <div className="space-y-2">
          <fieldset className="space-y-1" data-refund-payments>
            <legend className="label">Payment to Refund</legend>
            {props.payments.map((p) => (
              <label key={p.key} className="flex items-start gap-2 text-sm">
                <input type="radio" name="refund-payment" checked={key === p.key} onChange={() => setKey(p.key)} disabled={pending} />
                <span>
                  {p.label} · up to {money(p.leftCents)}
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="label">Amount to Refund</span>
            <input className="input w-36 !py-1.5 text-sm" inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount to refund" data-refund-amount />
          </label>
          <label className="block">
            <span className="label">Reason</span>
            <input className="input !py-1.5 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for the refund" data-refund-reason />
          </label>
          {props.staysBooked && (
            <div role="radiogroup" aria-label="Balance Due" className="flex flex-wrap gap-4 text-sm" data-refund-balance-mode>
              {REFUND_BALANCE_MODES.map((m) => (
                <label key={m} className="flex items-center gap-1.5">
                  <input type="radio" name="refundBalanceMode" value={m} checked={mode === m} disabled={pending} onChange={() => setMode(m)} />
                  {REFUND_BALANCE_LABEL[m]}
                </label>
              ))}
            </div>
          )}
          <button className="btn-ghost !py-1.5 text-sm" disabled={pending || cardBlocked(pay)} onClick={next} data-refund-next>
            Refund
          </button>
        </div>
      ) : (
        <p className="text-sm text-muted">Nothing left to refund.</p>
      )}
      {cardBlocked(pay) && props.notReadyReason && <p className="mt-2 text-sm"><b>Not active yet:</b> {props.notReadyReason}</p>}
      {ask && (
        <div role="alertdialog" aria-label="Confirm refund" className="mt-3 rounded-lg border-2 border-coral bg-[#FDF1EF] p-3" data-refund-confirm>
          <p className="text-sm">Order number {props.orderNo}</p>
          <p className="font-bold">
            Refund {money(ask.cents)} {to(ask.pay)}? This cannot be undone.
          </p>
          <p className="text-sm">Reason: {reason.trim()}</p>
          <div className="mt-2 flex gap-2">
            <button
              className="btn-dark !py-1.5 text-sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await refundPaymentAction(props.orderId, ask.pay.key, (ask.cents / 100).toFixed(2), reason, props.staysBooked ? mode : "final");
                  setMsg(r);
                  setAsk(null);
                  if (r.ok) {
                    setAmount("");
                    setReason("");
                    setMode("final");
                  }
                })
              }
            >
              Confirm
            </button>
            <button className="btn-ghost !py-1.5 text-sm" disabled={pending} onClick={() => setAsk(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {msg?.message && <p className={`mt-2 text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`}>{msg.message}</p>}
      {props.refunds.length > 0 && (
        <table className="mt-3 w-full text-sm" data-refunds>
          <thead>
            <tr><th className="th">Date and Time</th><th className="th">Amount</th><th className="th">By</th><th className="th">Balance Due</th><th className="th">Result</th><th className="th">Refund ID</th></tr>
          </thead>
          <tbody>
            {props.refunds.map((r) => (
              <tr key={r.id}>
                <td className="td">{r.when}</td>
                <td className="td">{r.amount}</td>
                <td className="td">{r.by}</td>
                <td className="td" data-refund-balance>{r.balance}</td>
                <td className={`td ${r.result === "Failed" ? "font-bold text-coral-dark" : ""}`}>{r.result}{r.error ? `: ${r.error}` : ""}</td>
                <td className="td text-xs">{r.refundId ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
