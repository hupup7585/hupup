"use client";

import { useState, useTransition } from "react";
import { achirdSwitchAction, googleLiveSwitchAction } from "./actions";
import { SwitchConfirm } from "@/components/staff/SwitchConfirm";
import Segmented from "@/components/Segmented";

/** The two Owner-only voice switches (Abraham, Nov 15, 2026). Both start off. */
export default function VoiceSwitches(p: { achird: boolean; allUploaded: boolean; missing: number; google: boolean; googleKey: boolean; guard?: boolean; phrase?: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) => start(async () => setMsg(await fn()));
  return (
    <section className="card mb-4 grid gap-3 p-4 text-sm" data-voice-switches>
      {/* MN-08: the count of recording slots with no recording yet (each is said by the computer voice until it has one) */}
      <p className="font-semibold" data-missing-clips={p.missing}>Missing Clips: {p.missing}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b>Achird for the whole line: Not used (Abraham, Dec 3)</b>{" "}
          <span className="text-muted">
            {p.achird ? "On (turn it off)." : "Off."} The hotline voice is Puck forever, so this can no longer be turned on. Recordings still play wherever every part is recorded.
          </span>
        </div>
        <Segmented
          on={p.achird}
          disabled={pending || !p.achird}
          confirmOn="Achird is not used."
          onChange={(next) => run(() => achirdSwitchAction(next))}
          ariaLabel="Achird for the whole line"
          data-switch="achirdWholeLine"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div>
          <b>Google voice (Puck) for the changing parts</b>{" "}
          <span className="text-muted">
            {p.google ? "On." : "Off."} Google speaks names, amounts and dates in Puck during the call. It needs a Google Cloud account with a card and GOOGLE_TTS_API_KEY in Vercel {p.googleKey ? "(the key is there)" : "(not there yet)"}, and it can cost money.
          </span>
        </div>
        <Segmented
          on={p.google}
          disabled={pending || (!p.google && !p.googleKey)}
          confirmOn="Turn on the Google voice (Puck) for the changing parts? Google may charge for this."
          onChange={(next) => {
            const box = document.querySelector("[data-voice-switches] [data-switch-confirm]");
            const val = (n: string) => (box?.querySelector(`input[name="${n}"]`) as HTMLInputElement | null)?.value ?? "";
            run(() => googleLiveSwitchAction(next, { code: val("switchCode"), typed: val("switchTyped") }));
          }}
          ariaLabel="Google voice (Puck) for the changing parts"
          data-switch="googleLiveVoice"
        />
      </div>
      {p.guard && !p.google && p.googleKey && <SwitchConfirm sw="googleLiveVoice" label="the paid Google voice" phrase={p.phrase ?? "TURN ON GOOGLE VOICE"} />}
      {msg && <p className={`text-xs font-semibold ${msg.ok ? "text-navy" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </section>
  );
}
