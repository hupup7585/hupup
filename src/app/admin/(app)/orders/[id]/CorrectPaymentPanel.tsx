"use client";

import { useState, useTransition } from "react";
import { correctPaymentAction, type ActionResult } from "../actions";
import { requestCorrectionAction } from "./money-alt-actions";

/** Correct (Q57, Abraham, Dec 1, 2026): Owner only. Fixes the recorded amount paid; never charges or refunds a card. */
/** Y46 (Off to start): `ask` = a Secretary's correction is only sent to the Owner, who approves it on this page. */
export default function CorrectPaymentPanel(props: { orderId: number; paidCents: number; ask?: boolean }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState((props.paidCents / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="btn-ghost text-sm" onClick={() => setOpen(true)} data-correct-payment-open>
        Correct
      </button>
    );
  return (
    <div className="mt-2 rounded-lg border border-line p-3" data-correct-payment>
      <p className="mb-2 text-xs text-muted">{props.ask ? "Send the right amount paid to the Owner. Nothing changes until the Owner approves it. No card is charged or refunded." : "Fix the amount recorded as paid. The old amount, who changed it, when and why are kept. No card is charged or refunded."}</p>
      <label className="block">
        <span className="label">Right Amount Paid</span>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} name="correctAmount" />
      </label>
      <label className="mt-2 block">
        <span className="label">Reason</span>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} name="correctReason" required maxLength={500} />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-dark" disabled={pending || !reason.trim()} onClick={() => start(async () => setMsg(props.ask ? await requestCorrectionAction(props.orderId, amount, reason, props.paidCents) : await correctPaymentAction(props.orderId, amount, reason, props.paidCents)))}>
          {pending ? "Saving..." : props.ask ? "Send to the Owner" : "Save Correction"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Close</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
