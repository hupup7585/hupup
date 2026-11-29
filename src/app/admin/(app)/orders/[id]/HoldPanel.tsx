"use client";

import { useState, useTransition } from "react";
import { putOnHoldAction, releaseHoldAction, type ActionResult } from "../actions";

/**
 * Staff hold on the order page (Abraham, Nov 26, 2026, 11:19 PM): put the order on hold for a length (minutes, hours,
 * days) or until an exact date and time (Eastern); while it is on hold, extend or shorten it, or release it early.
 */
export default function HoldPanel(props: { orderId: number; onHold: boolean; label: string | null; explain: string; canHold: boolean }) {
  const [mode, setMode] = useState<"length" | "exact">("length");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  if (!props.onHold && !props.canHold) return null;
  return (
    <div className="card p-5" data-hold-panel>
      <h2 className="mb-1 font-bold">{props.onHold ? "On hold" : "Put on hold"}</h2>
      {props.label && <p className="mb-2 text-sm font-semibold text-navy" data-hold-until>{props.label}</p>}
      <p className="mb-3 text-xs text-muted">{props.explain}</p>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => setMsg(await putOnHoldAction(props.orderId, f)));
        }}
      >
        <div className="flex gap-3 text-sm">
          <label className="flex items-center gap-1"><input type="radio" checked={mode === "length"} onChange={() => setMode("length")} /> For how long</label>
          <label className="flex items-center gap-1"><input type="radio" checked={mode === "exact"} onChange={() => setMode("exact")} /> Until a date and time</label>
        </div>
        {mode === "length" ? (
          <div className="flex gap-2">
            <input name="amount" inputMode="numeric" className="input w-24" placeholder="2" aria-label="How long" />
            <select name="unit" className="input w-32" defaultValue="hours" aria-label="Minutes, hours or days">
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </div>
        ) : (
          <div className="flex gap-2">
            <input type="date" name="date" className="input" aria-label="End date" />
            <input type="time" name="time" className="input w-32" aria-label="End time (Eastern)" />
            <span className="self-center text-xs text-muted">Eastern time</span>
          </div>
        )}
        <button className="btn-dark" disabled={pending}>{pending ? "Saving..." : props.onHold ? "Change the end of the hold" : "Put on hold"}</button>
      </form>
      {props.onHold && (
        <button
          type="button"
          className="mt-3 text-sm font-bold text-[#C83A2F]"
          disabled={pending}
          data-release-hold
          onClick={() => {
            if (!window.confirm("Release the hold now? The items become free for others right away. The order is kept as Hold expired.")) return;
            start(async () => setMsg(await releaseHoldAction(props.orderId)));
          }}
        >
          Release the hold now
        </button>
      )}
      {msg && <p role="status" className={`mt-2 text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</p>}
    </div>
  );
}
