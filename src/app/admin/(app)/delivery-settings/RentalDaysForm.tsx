"use client";

import { useState, useTransition } from "react";
import { saveRentalDaysAction, undoRentalDaysAction } from "./area-actions";
import Segmented from "@/components/Segmented";

type Init = { window: string; pickupBy: string; reuse: boolean; pickupRules: Record<string, string>; typeTimes: Record<string, { window?: string; pickupBy?: string }> };

/** Item 42 (new plan, Abraham, Dec 2, 2026): Delivery settings > Rental days. */
export default function RentalDaysForm({ initial, weekdays, rules, types, connected }: { initial: Init; weekdays: readonly string[]; rules: Record<string, string>; types: { id: string; name: string }[]; connected: boolean }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const setType = (id: string, k: "window" | "pickupBy", val: string) => setV((x) => ({ ...x, typeTimes: { ...x.typeTimes, [id]: { ...x.typeTimes[id], [k]: val } } }));
  const run = (f: () => Promise<{ ok: boolean; message: string }>, reload = false) =>
    start(async () => {
      const r = await f();
      setMsg(r);
      if (r.ok && reload) location.reload();
    });
  const later = !connected && <span className="ml-2 rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-bold text-[#8A5A00]" data-needs-connect>Needs Claude to Connect</span>;
  return (
    <div className="space-y-4" data-rental-days>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Delivery Window</span>
          <input className="input" value={v.window} placeholder="9:00 AM – 12:00 PM" onChange={(e) => setV({ ...v, window: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Blank uses 9:00 AM – 12:00 PM, as today.</span>
        </label>
        <label className="block">
          <span className="label">Pickup Time</span>
          <input className="input" value={v.pickupBy} placeholder="9:00 AM" onChange={(e) => setV({ ...v, pickupBy: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">The time the rental is ready outside on the pickup day. Blank uses 9:00 AM.</span>
        </label>
      </div>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Segmented on={v.reuse} onChange={(x) => setV({ ...v, reuse: x })} ariaLabel="Same-day reuse" /> Same-Day Reuse{later}
      </div>
      <p className="-mt-2 text-xs text-muted">On (as today): a unit picked up in the morning can go out again that day.</p>
      <fieldset>
        <legend className="label">Pickup Day for Each Weekday of Delivery{later}</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {weekdays.map((d) => (
            <label key={d} className="block">
              <span className="text-sm">{d}</span>
              <select className="input" value={v.pickupRules[d] ?? "next_open_day"} onChange={(e) => setV({ ...v, pickupRules: { ...v.pickupRules, [d]: e.target.value } })}>
                {Object.entries(rules).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="label">Each Item Type&rsquo;s Own Times{later}</legend>
        <p className="text-xs text-muted">Blank uses the times above.</p>
        {types.map((t) => (
          <div key={t.id} className="grid items-end gap-2 sm:grid-cols-3" data-rental-type={t.id}>
            <b className="text-sm">{t.name}</b>
            <label className="block"><span className="label">Delivery Window</span><input className="input" value={v.typeTimes[t.id]?.window ?? ""} onChange={(e) => setType(t.id, "window", e.target.value)} /></label>
            <label className="block"><span className="label">Pickup Time</span><input className="input" value={v.typeTimes[t.id]?.pickupBy ?? ""} onChange={(e) => setType(t.id, "pickupBy", e.target.value)} /></label>
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-dark" disabled={pending} onClick={() => run(() => saveRentalDaysAction(v))} data-save-rental-days>{pending ? "Saving..." : "Save Rental Days"}</button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => run(() => undoRentalDaysAction(), true)} data-undo-rental-days>Undo the Last Change</button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
