"use client";

import { useState, useTransition } from "react";
import { clearTaxOverrideAction, setTaxOverrideAction, type TaxOverrideResult } from "./tax-override-actions";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * New plan WF-37: an order's sales tax set by hand, with a reason (Owner, or the tick "Change an Order's Sales Tax by
 * Hand"; never Delivery). Shown while the switch is on, or while this order has a tax set by hand (to take it back).
 */
export default function TaxOverridePanel(props: { orderId: number; taxCents: number; set: { cents: number; noTax: boolean; reason: string; by: string; usualCents: number } | null; switchOn: boolean; priced: boolean }) {
  const [amount, setAmount] = useState(props.set ? (props.set.cents / 100).toFixed(2) : "");
  const [noTax, setNoTax] = useState(props.set?.noTax ?? false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<TaxOverrideResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-tax-override-panel>
      <h2 className="font-bold">Sales Tax by Hand</h2>
      <p className="mb-2 text-xs text-muted">Set this order&apos;s sales tax yourself, with a reason (kept in Activity). Nothing is charged or refunded here; a payment link sent afterwards asks for the new total. The amount stays when items are changed later, until Back to the Usual Tax.</p>
      {props.set ? (
        <p className="mb-2 text-sm" data-tax-override-now>
          Sales tax set by hand: <b>{money(props.set.cents)}</b>{props.set.noTax ? " (no sales tax)" : ""} ({props.set.reason}), by {props.set.by}. The usual tax was {money(props.set.usualCents)}.
        </p>
      ) : (
        <p className="mb-2 text-sm">Sales tax now: <b>{money(props.taxCents)}</b> (the usual amount).</p>
      )}
      {!props.switchOn ? (
        <p className="mb-2 text-sm text-muted" data-tax-override-switch-off>Sales tax by hand is turned off in General Settings: a new amount cannot be set, but this order can go back to the usual tax.</p>
      ) : !props.priced ? (
        <p className="mb-2 text-sm text-muted">This order is not priced yet: price it first (Send Payment Link or Edit Order).</p>
      ) : (
        <>
          <label className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={noTax} onChange={(e) => setNoTax(e.target.checked)} name="taxOverrideNoTax" />
            No Sales Tax ($0)
          </label>
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            {!noTax && (
              <label className="block"><span className="label">Sales Tax Amount ($)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} name="taxOverrideAmount" /></label>
            )}
            <label className="block"><span className="label">Reason</span><input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} name="taxOverrideReason" placeholder="Why this tax (kept in Activity)" /></label>
          </div>
          <button type="button" className="btn-dark mt-2" disabled={pending} onClick={() => start(async () => setMsg(await setTaxOverrideAction(props.orderId, amount, noTax, reason)))}>{pending ? "Saving..." : "Set Sales Tax"}</button>
        </>
      )}
      {props.set && (
        <button type="button" className="btn-ghost mt-2 ml-2" disabled={pending} onClick={() => start(async () => setMsg(await clearTaxOverrideAction(props.orderId, reason)))}>Back to the Usual Tax</button>
      )}
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </div>
  );
}
