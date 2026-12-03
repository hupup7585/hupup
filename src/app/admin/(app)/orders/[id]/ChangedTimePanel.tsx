"use client";

import { useState, useTransition } from "react";
import { notifyChangedTimeAction } from "../actions";
import { CHANGED_TIME_MODES } from "@/lib/changed-time-modes";

/** Books deep check BK-02: tell the customer of a changed delivery time, chosen per change (No Message by default). */
export default function ChangedTimePanel(props: { orderId: number; time: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string; words?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card p-5" data-changed-time-panel>
      <h2 className="mb-1 font-bold">Notify the Customer of a Changed Time</h2>
      <p className="mb-3 text-xs text-muted">After you change the delivery time, choose how to tell the customer. Text and email words are a draft until approved; nothing goes out on Shabbos or Yom Tov.</p>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => setMsg(await notifyChangedTimeAction(props.orderId, f)));
        }}
      >
        <input name="time" className="input w-32" defaultValue={props.time} placeholder="8:10 PM" aria-label="New Time" />
        <select name="mode" className="input" defaultValue="none" aria-label="How to Tell the Customer">
          {Object.entries(CHANGED_TIME_MODES).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <button className="btn-primary" disabled={pending}>Notify</button>
      </form>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-navy" : "text-red-700"}`}>{msg.message}</p>}
      {msg?.words && <p className="mt-1 text-xs text-muted" data-changed-time-words>{msg.words}</p>}
    </div>
  );
}
