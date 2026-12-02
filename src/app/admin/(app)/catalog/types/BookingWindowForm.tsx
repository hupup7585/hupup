"use client";

import { useState, useTransition } from "react";
import { saveBookingWindowAction, undoBookingWindowAction, type TypesResult } from "./actions";

type Row = { months?: string; days?: string; earliest?: string };

/** Item 43 (new plan, Abraham, Dec 2, 2026): the phone booking window, for everyone and for each category. */
export default function BookingWindowForm({ initial, categories, connected }: { initial: { months: string; days: string; earliest: string; byCategory: Record<string, Row> }; categories: { id: number; name: string }[]; connected: boolean }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<TypesResult | null>(null);
  const [pending, start] = useTransition();
  const setCat = (id: number, k: keyof Row, val: string) => setV((x) => ({ ...x, byCategory: { ...x.byCategory, [id]: { ...x.byCategory[id], [k]: val } } }));
  const run = (f: () => Promise<TypesResult>, reload = false) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && reload) location.reload();
    });
  return (
    <div className="card space-y-4 p-4" data-booking-window>
      {!connected && <p className="rounded-xl bg-[#FFF4D6] px-3 py-2 text-sm font-semibold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect: the phone still books up to 3 months ahead from today until the phone line reads these numbers.</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Months Ahead</span>
          <input className="input" inputMode="numeric" value={v.months} onChange={(e) => setV({ ...v, months: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">How many months ahead a caller can book. 3 to start.</span>
        </label>
        <label className="block">
          <span className="label">Days Ahead (Instead of Months)</span>
          <input className="input" inputMode="numeric" value={v.days} onChange={(e) => setV({ ...v, days: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Blank uses the months.</span>
        </label>
        <label className="block">
          <span className="label">Earliest Day (Days From Today)</span>
          <input className="input" inputMode="numeric" value={v.earliest} onChange={(e) => setV({ ...v, earliest: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">0 means callers can book for today, as now.</span>
        </label>
      </div>
      <div className="space-y-2">
        <p className="text-sm text-muted">Each category can have its own numbers. Leave them blank to use the ones above.</p>
        {categories.map((c) => (
          <div key={c.id} className="grid items-end gap-2 sm:grid-cols-4" data-window-category={c.id}>
            <b className="text-sm">{c.name}</b>
            <label className="block"><span className="label">Months Ahead</span><input className="input" inputMode="numeric" value={v.byCategory[c.id]?.months ?? ""} onChange={(e) => setCat(c.id, "months", e.target.value)} /></label>
            <label className="block"><span className="label">Days Ahead</span><input className="input" inputMode="numeric" value={v.byCategory[c.id]?.days ?? ""} onChange={(e) => setCat(c.id, "days", e.target.value)} /></label>
            <label className="block"><span className="label">Earliest Day</span><input className="input" inputMode="numeric" value={v.byCategory[c.id]?.earliest ?? ""} onChange={(e) => setCat(c.id, "earliest", e.target.value)} /></label>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveBookingWindowAction(v))} data-save-booking-window>{pending ? "Saving..." : "Save the Booking Window"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoBookingWindowAction(), true)} data-undo-booking-window>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
