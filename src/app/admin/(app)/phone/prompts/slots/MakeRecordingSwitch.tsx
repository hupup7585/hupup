"use client";

import { useState, useTransition } from "react";
import { makeRecordingSwitchAction } from "./actions";
import { SwitchConfirm } from "@/components/staff/SwitchConfirm";
import Segmented from "@/components/Segmented";

/** M3 alternative (Dec 3, 2026): the Owner's Make Recording switch. Off to start; it uses the paid Google voice. */
export default function MakeRecordingSwitch(p: { on: boolean; googleKey: boolean; guard?: boolean; label: string; phrase: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="card mb-4 grid gap-2 p-4 text-sm" data-make-recording-switch>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b>Make Recording With the Google Voice</b>{" "}
          <span className="text-muted">
            {p.on ? "On." : "Off (today: Hark makes every recording)."} When on, each confirmed slot has a Make Recording button. The file waits on the slot until you listen and press Use This One. It
            needs GOOGLE_TTS_API_KEY in Vercel {p.googleKey ? "(the key is there)" : "(not there yet)"}, and Google charges for it.
          </span>
        </div>
        <Segmented
          on={p.on}
          disabled={pending || (!p.on && !p.googleKey)}
          confirmOn="Turn on Make Recording? Google may charge for each recording made."
          onChange={(next) => {
            const box = document.querySelector("[data-make-recording-switch] [data-switch-confirm]");
            const val = (n: string) => (box?.querySelector(`input[name="${n}"]`) as HTMLInputElement | null)?.value ?? "";
            start(async () => setMsg(await makeRecordingSwitchAction(next, { code: val("switchCode"), typed: val("switchTyped") })));
          }}
          ariaLabel="Make Recording with the Google voice"
          data-switch="makeRecordingOn"
        />
      </div>
      {p.guard && !p.on && p.googleKey && <SwitchConfirm sw="makeRecordingOn" label={p.label} phrase={p.phrase} />}
      {msg && <p className={`text-xs font-semibold ${msg.ok ? "text-navy" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </section>
  );
}
