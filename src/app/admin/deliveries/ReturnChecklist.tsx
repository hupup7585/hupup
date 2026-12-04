"use client";

import { useState, useTransition } from "react";
import { returnCheckAction } from "./actions";

/** New plan CR-12-7 (returnChecklistOn, Off): the pickup return checklist, one row per unit on the order. */
const pressId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

export default function ReturnChecklist({ orderId, units, saved }: { orderId: number; units: { unitId: number; code: string; productName: string }[]; saved: Record<string, string> | null }) {
  const [marks, setMarks] = useState<Record<string, string>>(() => ({ ...(saved ?? {}) }));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(saved ? { ok: true, message: "Checklist saved earlier. Saving again replaces it." } : null);
  const [pending, start] = useTransition();
  return (
    <fieldset className="mt-3 rounded border border-line p-3" data-return-checklist>
      <legend className="px-1 text-sm font-bold">Return Checklist</legend>
      <ul className="space-y-2 text-sm">
        {units.map((u) => (
          <li key={u.unitId} className="flex flex-wrap items-center gap-2">
            <span className="min-w-32 font-semibold">{u.code} · {u.productName}</span>
            {(["returned", "damaged", "missing"] as const).map((m) => (
              <label key={m} className="inline-flex items-center gap-1">
                <input type="radio" name={`rc-${orderId}-${u.unitId}`} value={m} checked={marks[String(u.unitId)] === m} onChange={() => setMarks((x) => ({ ...x, [String(u.unitId)]: m }))} />
                {m === "returned" ? "Returned" : m === "damaged" ? "Damaged" : "Missing"}
              </label>
            ))}
          </li>
        ))}
      </ul>
      <label className="mt-2 block text-sm">
        Note (Optional)
        <input className="input mt-1 w-full" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="button" className="btn-ghost mt-2" disabled={pending} onClick={() => start(async () => setMsg(await returnCheckAction(orderId, marks, note, pressId())))}>
        Save Checklist
      </button>
      {msg && <p className={`mt-1 text-sm ${msg.ok ? "text-muted" : "font-bold text-coral-dark"}`} role="status">{msg.message}</p>}
    </fieldset>
  );
}
