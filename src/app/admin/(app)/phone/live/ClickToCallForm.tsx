"use client";

import { useActionState } from "react";
import { clickToCallAction } from "./actions";

/** New plan F8: the Owner's click-to-call form (shown only when the switch is on, to the Owner). */
export default function ClickToCallForm({ staffPhone }: { staffPhone: string }) {
  const [state, action, pending] = useActionState(clickToCallAction, null);
  return (
    <form action={action} className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" data-click-to-call>
      <label className="grid gap-1">
        <span className="label">Your Phone (Rings First)</span>
        <input name="staffPhone" type="tel" defaultValue={staffPhone} className="input" required />
      </label>
      <label className="grid gap-1">
        <span className="label">Customer&rsquo;s Number</span>
        <input name="customerPhone" type="tel" className="input" required />
      </label>
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? "Calling…" : "Call"}</button>
      {state?.message ? (
        <p className={`text-sm sm:col-span-3 ${state.ok ? "text-green-700" : "text-red-700"}`} role="status">{state.message}</p>
      ) : null}
      <p className="text-xs text-muted sm:col-span-3">The customer sees the business&rsquo;s callback number, never your phone. Each call costs money (two phone legs).</p>
    </form>
  );
}
