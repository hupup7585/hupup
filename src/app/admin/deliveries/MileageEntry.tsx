"use client";

import { useState, useTransition } from "react";
import { Gauge } from "lucide-react";
import { driverMileageAction } from "./actions";

/** Delivery idea #7 (driverMileageMode, off = hidden): the person's own trip miles, into the Books mileage log. */
export default function MileageEntry({ mode, vehicles, days, today, logged }: { mode: "miles" | "odometer"; vehicles: string[]; days: string[]; today: string; logged: number }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="no-print card mb-4 space-y-2 p-3"
      data-mileage-entry
      action={(f) => start(async () => setMsg(await driverMileageAction(f)))}
    >
      <h2 className="flex items-center gap-2 font-semibold">
        <Gauge className="h-4 w-4" aria-hidden /> Log Miles
      </h2>
      <p className="text-sm text-gray-600">Logged today: {logged} miles.</p>
      <div className="flex flex-wrap gap-2">
        {days.length > 1 && (
          <select name="tripDate" aria-label="Trip Date" className="input w-auto" defaultValue={today}>
            {days.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
        {vehicles.length > 0 && (
          <select name="vehicle" aria-label="Vehicle" className="input w-auto" required defaultValue="">
            <option value="" disabled>Vehicle</option>
            {vehicles.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        )}
        {mode === "miles" ? (
          <input name="miles" aria-label="Miles Driven" className="input w-32" inputMode="decimal" placeholder="Miles" required />
        ) : (
          <>
            <input name="start" aria-label="Start Odometer" className="input w-36" inputMode="decimal" placeholder="Start Odometer" required />
            <input name="end" aria-label="End Odometer" className="input w-36" inputMode="decimal" placeholder="End Odometer" required />
          </>
        )}
        <button className="btn-dark" disabled={pending}>Save Miles</button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-green-700" : "text-[#b3261e]"}`} role="status">{msg.message}</p>}
    </form>
  );
}
