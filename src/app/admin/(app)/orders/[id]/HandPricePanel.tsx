"use client";

import { useState, useTransition } from "react";
import { clearHandPriceAction, setHandPriceAction, type HandPriceResult } from "./hand-price-actions";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Price on an order by hand (new plan item 58): Owner only, shown while the switch in General Settings is on. */
export default function HandPricePanel(props: { orderId: number; rentalsCents: number; hand: { cents: number; reason: string; by: string | null; at: string | null } | null; blocked: string | null; switchOn?: boolean }) {
  const on = props.switchOn !== false;
  const [amount, setAmount] = useState(props.hand ? (props.hand.cents / 100).toFixed(2) : "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<HandPriceResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-hand-price-panel>
      <h2 className="font-bold">Price by Hand</h2>
      <p className="mb-2 text-xs text-muted">Set the rentals amount for this order yourself. Delivery and sales tax are still added as usual. Nothing is charged or refunded here; the customer pays the new total with the usual payment link. While a price is set by hand, adding or removing items does not change it: set it again or go back to the usual price.</p>
      {props.hand ? (
        <p className="mb-2 text-sm" data-hand-price-now>
          Rentals set by hand: <b>{money(props.hand.cents)}</b> ({props.hand.reason}){props.hand.by ? `, by ${props.hand.by}` : ""}{props.hand.at ? ` on ${props.hand.at}` : ""}.
        </p>
      ) : (
        <p className="mb-2 text-sm">Rentals now: <b>{money(props.rentalsCents)}</b> (the usual price).</p>
      )}
      {props.blocked ? (
        <p className="text-sm text-muted" data-hand-price-blocked>{props.blocked}</p>
      ) : !on ? (
        <>
          <p className="mb-2 text-sm text-muted" data-hand-price-switch-off>Price by hand is turned off in General Settings: a new price cannot be set, but this order can go back to the usual price.</p>
          {props.hand && (
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => setMsg(await clearHandPriceAction(props.orderId)))}>Back to the Usual Price</button>
          )}
        </>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <label className="block"><span className="label">Rentals Amount ($)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} name="handAmount" /></label>
            <label className="block"><span className="label">Reason</span><input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} name="handReason" placeholder="Why this price (kept in Activity)" /></label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-dark" disabled={pending} onClick={() => start(async () => setMsg(await setHandPriceAction(props.orderId, amount, reason)))}>{pending ? "Saving..." : "Set Price"}</button>
            {props.hand && (
              <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => setMsg(await clearHandPriceAction(props.orderId)))}>Back to the Usual Price</button>
            )}
          </div>
        </>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </div>
  );
}
