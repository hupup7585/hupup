"use client";

import { useState, useTransition } from "react";
import Segmented from "@/components/Segmented";
import { saveDepositAction, undoDepositAction, type DepositResult } from "./actions";

export default function DepositForm({ initial, connected, wordsApproved = true, perItemOn = false }: { initial: { on: boolean; kind: string; value: string; days: string }; connected: boolean; wordsApproved?: boolean; perItemOn?: boolean }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<DepositResult | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<DepositResult>, reload = false) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && reload) location.reload();
    });
  return (
    <div className="card space-y-4 p-5" data-deposit-form>
      {!connected && <p className="rounded-xl bg-[#FFF4D6] px-3 py-2 text-sm font-semibold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect: orders are paid as today until payments read these settings.</p>}
      {connected && !wordsApproved && <p className="rounded-xl bg-[#FFF4D6] px-3 py-2 text-sm font-semibold text-[#8A5A00]" data-deposit-needs-words>The deposit can be turned on once the deposit words for customers below are approved. Until then orders are paid as today.</p>}
      <div className="flex items-center gap-2 font-semibold">
        <Segmented on={v.on} onChange={(x) => setV({ ...v, on: x })} ariaLabel="A deposit confirms the order" /> A Deposit Confirms the Order
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Deposit Is</span>
          <select className="input" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
            <option value="percent">A Percent of the Total</option>
            <option value="amount">A Set Amount</option>
            {(perItemOn || v.kind === "perItem") && <option value="perItem">Each Item&apos;s Own Deposit</option>}
          </select>
        </label>
        {v.kind === "perItem" ? (
          <p className="text-sm text-muted" data-deposit-per-item>Each item&apos;s deposit is set on Payments, More Payment Tools. An order&apos;s deposit is the items&apos; deposits added up, never more than the order total.</p>
        ) : (
        <label className="block">
          <span className="label">{v.kind === "amount" ? "Amount ($)" : "Percent"}</span>
          <input className="input" inputMode="decimal" value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Never more than the order total.</span>
        </label>
        )}
        <label className="block">
          <span className="label">Rest Due (Days Before Delivery)</span>
          <input className="input" inputMode="numeric" value={v.days} onChange={(e) => setV({ ...v, days: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">0 means on the delivery day.</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveDepositAction(v))} data-save-deposit>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoDepositAction(), true)} data-undo-deposit>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
