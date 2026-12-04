"use client";

import { useState, useTransition } from "react";
import { driverCleanAction } from "./actions";

/** Admin idea #4 (driverCleanMarkOn, Off): Mark Cleaned per unit on a pickup stop, with the item's cleaning steps. */
export default function CleanMark({ orderId, units }: { orderId: number; units: { unitId: number; code: string; productName: string; steps: string[] }[] }) {
  const [ticks, setTicks] = useState<Record<number, string[]>>({});
  const [msg, setMsg] = useState<Record<number, { ok: boolean; message: string }>>({});
  const [pending, start] = useTransition();
  return (
    <fieldset className="mt-3 rounded border border-line p-3" data-clean-mark>
      <legend className="px-1 text-sm font-bold">Cleaning</legend>
      <ul className="space-y-3 text-sm">
        {units.map((u) => (
          <li key={u.unitId}>
            <div className="font-semibold">{u.code} · {u.productName}</div>
            {u.steps.map((s) => (
              <label key={s} className="mr-3 inline-flex min-h-11 items-center gap-1">
                <input type="checkbox" className="h-5 w-5" checked={(ticks[u.unitId] ?? []).includes(s)} onChange={(e) => setTicks((t) => ({ ...t, [u.unitId]: e.target.checked ? [...(t[u.unitId] ?? []), s] : (t[u.unitId] ?? []).filter((x) => x !== s) }))} />
                {s}
              </label>
            ))}
            <div>
              <button type="button" className="btn-ghost mt-1 min-h-11" disabled={pending} onClick={() => start(async () => { const r = await driverCleanAction(orderId, u.unitId, ticks[u.unitId] ?? []); setMsg((m) => ({ ...m, [u.unitId]: r })); })}>
                Mark Cleaned
              </button>
              {msg[u.unitId] && <span className={`ml-2 ${msg[u.unitId].ok ? "text-muted" : "font-bold text-coral-dark"}`} role="status">{msg[u.unitId].message}</span>}
            </div>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
