"use client";

import { useState, useTransition } from "react";
import { saveOrderNumberAction, undoOrderNumberAction, type OrderNumberResult } from "./actions";

export default function OrderNumberForm({ next, lowest, prefix, connected }: { next: number; lowest: number; prefix: string; connected: boolean }) {
  const [v, setV] = useState({ next: String(next), prefix });
  const [msg, setMsg] = useState<OrderNumberResult | null>(null);
  const [pending, start] = useTransition();
  const [confirmFor, setConfirmFor] = useState<string | null>(null); // the number a big jump was confirmed for
  const run = (f: () => Promise<OrderNumberResult>) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      setConfirmFor(r.needsConfirm ? v.next : null);
      if (r.ok) location.reload();
    });
  return (
    <div className="card space-y-4 p-5" data-order-number-form>
      <label className="block max-w-xs">
        <span className="label">Next Order Number</span>
        <input className="input" inputMode="numeric" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} />
        <span className="mt-1 block text-xs text-muted">The number the next new order gets. It can only go up (at least {next}). The highest number used so far is {lowest - 1}.</span>
      </label>
      <label className="block max-w-xs">
        <span className="label">Prefix</span>
        <input className="input" value={v.prefix} maxLength={6} placeholder="None" onChange={(e) => setV({ ...v, prefix: e.target.value })} />
        <span className="mt-1 block text-xs text-muted">Up to 6 letters or numbers, like HU. None to start.</span>
        {!connected && <span className="mt-1 inline-block rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveOrderNumberAction({ ...v, confirmed: confirmFor === v.next }))} data-save-order-number>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoOrderNumberAction())} data-undo-order-number>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
