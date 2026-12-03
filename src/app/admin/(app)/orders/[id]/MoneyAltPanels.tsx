"use client";

import { useState, useTransition } from "react";
import { changePaymentMethodAction, decideCorrectionAction } from "./money-alt-actions";

type Msg = { ok: boolean; message: string } | null;
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const Note = ({ msg }: { msg: Msg }) => (msg ? <span className={`text-sm ${msg.ok ? "text-[#1f6f3a]" : "text-[#b3261e]"}`}>{msg.message}</span> : null);

/** Y45: change how a recorded payment was paid (no money moves), logged with the old and new way. */
export function ChangePaymentMethodPanel(props: { orderId: number; current: string | null; methods: { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState(props.methods.find((m) => m.value !== props.current)?.value ?? "cash");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="btn-ghost text-sm" onClick={() => setOpen(true)} data-change-method-open>Change Payment Method</button>;
  return (
    <div className="mt-2 rounded-lg border border-line p-3" data-change-method>
      <p className="mb-2 text-xs text-muted">Changes only how the payment is recorded as paid. No card is charged or refunded. Who changed it, when and why are kept.</p>
      <label className="block"><span className="label">Paid By</span>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{props.methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
      </label>
      <label className="mt-2 block"><span className="label">Reason</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-dark" disabled={pending || !reason.trim()} onClick={() => start(async () => setMsg(await changePaymentMethodAction(props.orderId, method, reason)))}>{pending ? "Saving..." : "Save Payment Method"}</button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Close</button>
        <Note msg={msg} />
      </div>
    </div>
  );
}

/** Y46: the Secretary's corrections waiting for the Owner. */
export function CorrectionRequests(props: { orderId: number; requests: { id: number; cents: number; reason: string; by: string }[] }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!props.requests.length) return null;
  return (
    <div className="mt-2 rounded-lg border border-line p-3" data-correct-requests>
      <p className="mb-1 text-sm font-semibold">Payment Corrections Waiting for You</p>
      {props.requests.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span>Paid {usd(r.cents)}{r.by ? `, asked by ${r.by}` : ""}: {r.reason}</span>
          <button type="button" className="btn-dark text-sm" disabled={pending} onClick={() => start(async () => setMsg(await decideCorrectionAction(props.orderId, r.id, true)))}>Approve</button>
          <button type="button" className="btn-ghost text-sm" disabled={pending} onClick={() => start(async () => setMsg(await decideCorrectionAction(props.orderId, r.id, false)))}>Decline</button>
        </div>
      ))}
      <Note msg={msg} />
    </div>
  );
}
