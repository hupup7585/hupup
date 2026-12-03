"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDiscountAction, removeDiscountAction, type DiscountResult } from "./discount-actions";

const money = (c: number) => `$${(Math.abs(c) / 100).toFixed(2)}`;

export type DiscountRow = { id: number; cents: number; reason: string | null; paid: boolean; how: string; by: string; at: string };

/** Add Discount on an order (Abraham, Dec 2, 2026): dollars or percent, the whole order or one line, before or after delivery. */
export default function DiscountPanel(props: {
  orderId: number;
  canEdit: boolean;
  why: string | null;
  cancelled: boolean;
  lines: { id: number; name: string; cents: number }[];
  discounts: DiscountRow[];
  creditCents: number;
  maxNote: string | null;
  couponsOn?: boolean;
}) {
  const router = useRouter();
  const [type, setType] = useState<"amount" | "percent">("amount");
  const [value, setValue] = useState("");
  const [lineId, setLineId] = useState("order");
  const [after, setAfter] = useState(false);
  const [reason, setReason] = useState("");
  const [coupon, setCoupon] = useState("");
  const [msg, setMsg] = useState<DiscountResult | null>(null);
  const [pending, start] = useTransition();
  const done = (r: DiscountResult) => {
    setMsg(r);
    if (r.ok) {
      setValue("");
      setReason("");
      setCoupon("");
      router.refresh();
    }
  };
  return (
    <div className="card p-5" data-discount-panel>
      <h2 className="font-bold">Discounts</h2>
      <p className="mb-2 text-xs text-muted">Take money off this order. Each discount is its own line (Discount, with the reason if you write one) on the order, the payment link, the invoice and receipt, texts and emails, and in Books. Sales tax is worked out again on the lower amount. A promo already on the order comes first. The total never goes below $0.00. Nothing is charged or refunded here: on a paid order the difference shows as credit owed to the customer, and a refund stays the Owner&apos;s own step.</p>
      {props.discounts.length > 0 && (
        <ul className="mb-3 grid gap-1 text-sm" data-discount-list>
          {props.discounts.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2 py-1" data-discount={d.id}>
              <b>Discount{d.reason ? `: ${d.reason}` : ""}</b>
              <span>-{money(d.cents)}</span>
              <span className="text-xs text-muted">{d.how}. Added by {d.by}, {d.at}{d.paid ? ". Paid for" : ""}</span>
              {props.canEdit && (
                <button type="button" aria-label="Remove This Discount" title="Remove This Discount" className="ml-auto rounded-full px-2 font-bold text-[#C83A2F]" disabled={pending} data-discount-remove={d.id} onClick={() => start(async () => done(await removeDiscountAction(props.orderId, d.id)))}>
                  X
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {props.creditCents > 0 && (
        <p className="mb-2 rounded-lg bg-[#FFF8E1] p-2 text-sm font-semibold text-[#5C4600]" data-credit-owed>
          Credit Owed to the Customer: {money(props.creditCents)}. Nothing was refunded. To give it back, the Owner uses Refund.
        </p>
      )}
      {props.cancelled ? (
        <p className="text-sm text-muted">This order is cancelled.</p>
      ) : !props.canEdit ? (
        <p className="text-sm text-muted" data-discount-not-allowed>{props.why}</p>
      ) : (
        <div className="grid gap-2" data-add-discount>
          {props.couponsOn && (
            <label className="block" data-coupon-field>
              <span className="label">Coupon Code (Optional)</span>
              <input className="input" maxLength={20} value={coupon} onChange={(e) => setCoupon(e.target.value)} name="discountCoupon" placeholder="For example SUMMER10" />
              <span className="text-xs text-muted">With a code, the amount comes from the Owner&apos;s coupon list and the type and amount below are not used.</span>
            </label>
          )}
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="block">
              <span className="label">Discount Type</span>
              <select className="input" value={type} onChange={(e) => setType(e.target.value === "percent" ? "percent" : "amount")} name="discountType">
                <option value="amount">Dollar Amount ($)</option>
                <option value="percent">Percent (%)</option>
              </select>
            </label>
            <label className="block">
              <span className="label">{type === "percent" ? "Percent (0 to 100)" : "Amount ($)"}</span>
              <input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} name="discountValue" placeholder={type === "percent" ? "10" : "25.00"} />
            </label>
            <label className="block sm:col-span-2">
              <span className="label">Apply To</span>
              <select className="input" value={lineId} onChange={(e) => setLineId(e.target.value)} name="discountLine">
                <option value="order">Whole Order</option>
                {props.lines.map((l) => <option key={l.id} value={l.id}>{l.name} ({money(l.cents)})</option>)}
              </select>
            </label>
          </div>
          {lineId === "order" && (
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1"><input type="radio" name="discountWhen" checked={!after} onChange={() => setAfter(false)} /> Before the Delivery Fee (Usual)</label>
              <label className="flex items-center gap-1"><input type="radio" name="discountWhen" checked={after} onChange={() => setAfter(true)} /> After the Delivery Fee</label>
            </fieldset>
          )}
          <label className="block">
            <span className="label">Reason (Optional, the Customer Sees It)</span>
            <input className="input" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} name="discountReason" placeholder="For example Returning customer" />
          </label>
          {props.maxNote && <p className="text-xs text-muted">{props.maxNote}</p>}
          <div>
            <button type="button" className="btn-dark" disabled={pending || (!value.trim() && !coupon.trim())} data-add-discount-button onClick={() => start(async () => done(await addDiscountAction(props.orderId, { type, value, lineId, afterDelivery: lineId === "order" && after, reason, coupon })))}>
              {pending ? "Saving..." : "Add Discount"}
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`} role={msg.ok ? "status" : "alert"}>{msg.message}</p>}
    </div>
  );
}
