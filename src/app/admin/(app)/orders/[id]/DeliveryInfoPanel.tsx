"use client";

import { useState, useTransition } from "react";
import { saveDeliveryInfoAction, type ActionResult } from "../actions";
import { DELIVERY_INFO_EXPLAIN, DELIVERY_INFO_LABEL, DELIVERY_INFO_MAX } from "@/lib/delivery-info-words";

/** "Delivery info" on every order (decision 13 part 4, Nov 30, 2026, 10:44 PM ET): staff add details for the delivery team. */
export default function DeliveryInfoPanel(props: { orderId: number; text: string; lastEdit: string | null }) {
  const [text, setText] = useState(props.text);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-delivery-info-panel>
      <h2 className="font-bold">{DELIVERY_INFO_LABEL}</h2>
      <p className="mb-2 text-xs text-muted">{DELIVERY_INFO_EXPLAIN}</p>
      <textarea aria-label={DELIVERY_INFO_LABEL} className="input" rows={3} maxLength={DELIVERY_INFO_MAX} value={text} onChange={(e) => setText(e.target.value)} name="deliveryInfo" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => start(async () => setMsg(await saveDeliveryInfoAction(props.orderId, text)))}>
          {pending ? "Saving..." : "Save Delivery Info"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</span>}
      </div>
      {props.lastEdit && <p className="mt-2 text-xs text-muted" data-delivery-info-last>{props.lastEdit}</p>}
    </div>
  );
}
