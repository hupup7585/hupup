"use client";

import { useActionState } from "react";
import { transferCallAction } from "./actions";

/** A12: move a live call to another line (shown only when the switch is on, to who may call). */
export default function TransferCallForm({ callSid, lines }: { callSid: string; lines: { key: string; label: string }[] }) {
  const [state, action, pending] = useActionState(transferCallAction, null);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-end gap-2" data-move-call>
      <input type="hidden" name="callSid" value={callSid} />
      <label className="grid gap-1 text-sm">
        <span className="label">Move to Line</span>
        <select name="line" className="input" required defaultValue="">
          <option value="" disabled>Choose a Line</option>
          {lines.map((l) => (
            <option key={l.key} value={l.key}>{l.label}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn-ghost !py-1" disabled={pending}>{pending ? "Moving…" : "Move Call"}</button>
      {state?.message ? <p className={`w-full text-sm ${state.ok ? "text-green-700" : "text-red-700"}`} role="status">{state.message}</p> : null}
    </form>
  );
}
