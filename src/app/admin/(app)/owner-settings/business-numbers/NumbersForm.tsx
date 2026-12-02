"use client";

import { useState, useTransition } from "react";
import { saveBusinessNumbersAction, undoBusinessNumbersAction, type NumbersResult } from "./actions";

type Init = { hotline: string; infoAlertPhone: string; callbackCallerId: string; shared: { label: string; number: string }[] };

export default function NumbersForm({ initial, notConnected }: { initial: Init; notConnected: string[] }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<NumbersResult | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<NumbersResult>, reload = false) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && reload) location.reload();
    });
  const badge = (k: string) => notConnected.includes(k) && <span className="ml-2 rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>;
  const field = (k: "hotline" | "infoAlertPhone" | "callbackCallerId", label: string, help: string) => (
    <label className="block">
      <span className="label">{label}{badge(k)}</span>
      <input className="input" inputMode="tel" value={v[k]} placeholder="(845) 777-7585" onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      <span className="mt-1 block text-xs text-muted">{help}</span>
    </label>
  );
  return (
    <div className="card space-y-4 p-5" data-business-numbers>
      <div className="grid gap-3 sm:grid-cols-3">
        {field("hotline", "Hotline", "The number customers call. Blank uses (845) 777-7585.")}
        {/* item 65 + item 37 (Dec 2, 2026): the info@ alert number now lives on Owner Alerts, in one place */}
        <p className="self-center text-sm text-muted" data-info-alert-moved>
          Email alerts by text: set the number on <a className="underline" href="/admin/message-triggers?tab=alerts">Messages and Triggers, Owner Alerts</a>.
        </p>
        {field("callbackCallerId", "Number Shown on Call-Backs", "What customers see when called back from the voicemail menu. Blank uses (845) 777-7585.")}
      </div>
      <fieldset className="space-y-2">
        <legend className="label">Shared Numbers</legend>
        {v.shared.map((r, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2" data-shared-number>
            <label className="block"><span className="text-xs">Name</span><input className="input" value={r.label} maxLength={60} onChange={(e) => setV({ ...v, shared: v.shared.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} /></label>
            <label className="block"><span className="text-xs">Number</span><input className="input" inputMode="tel" value={r.number} onChange={(e) => setV({ ...v, shared: v.shared.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)) })} /></label>
            <button type="button" className="text-sm font-semibold text-coral underline" onClick={() => setV({ ...v, shared: v.shared.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn-ghost" onClick={() => setV({ ...v, shared: [...v.shared, { label: "", number: "" }] })}>Add a Number</button>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveBusinessNumbersAction(v))} data-save-business-numbers>{pending ? "Saving..." : "Save"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoBusinessNumbersAction(), true)} data-undo-business-numbers>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
