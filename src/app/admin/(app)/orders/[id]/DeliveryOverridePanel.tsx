"use client";

import { useState, useTransition } from "react";
import { clearDeliveryOverrideAction, setDeliveryOverrideAction, type DeliveryOverrideResult } from "./delivery-override-actions";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Payments decision Y2: delivery price by hand. Owner only, shown while the switch in All settings is on. */
export default function DeliveryOverridePanel(props: { orderId: number; deliveryCents: number; hand: { cents: number; reason: string } | null; blocked: string | null }) {
  const [amount, setAmount] = useState(props.hand ? (props.hand.cents / 100).toFixed(2) : "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<DeliveryOverrideResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-delivery-override-panel>
      <h2 className="font-bold">Delivery by Hand</h2>
      <p className="mb-2 text-xs text-muted">Set this order&rsquo;s delivery price yourself, with a reason (kept in Activity). Sales tax follows. Nothing is charged or refunded here.</p>
      <p className="mb-2 text-sm">{props.hand ? <>Delivery set by hand: <b>{money(props.hand.cents)}</b> ({props.hand.reason}).</> : <>Delivery now: <b>{money(props.deliveryCents)}</b> (the usual price).</>}</p>
      {props.blocked ? (
        <p className="text-sm text-muted">{props.blocked}</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <label className="block"><span className="label">Delivery Price ($)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} name="deliveryAmount" /></label>
            <label className="block"><span className="label">Reason</span><input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} name="deliveryReason" placeholder="Why this price (kept in Activity)" /></label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-dark" disabled={pending} onClick={() => start(async () => setMsg(await setDeliveryOverrideAction(props.orderId, amount, reason)))}>{pending ? "Saving..." : "Set Delivery Price"}</button>
            {props.hand && <button type="button" className="btn-ghost" disabled={pending} onClick={() => start(async () => setMsg(await clearDeliveryOverrideAction(props.orderId)))}>Back to the Usual Price</button>}
          </div>
        </>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </div>
  );
}
