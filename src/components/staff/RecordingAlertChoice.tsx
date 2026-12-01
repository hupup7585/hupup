"use client";

import { useState, useTransition } from "react";
import { recordingAlertChoiceAction } from "@/app/admin/(app)/phone/prompts/actions";

/**
 * The Owner's choice for one changed recording (Abraham, Nov 29, 2026, 3:40 PM), until its new recording is uploaded.
 * Option A is the default.
 */
export default function RecordingAlertChoice({ slot, choice, clipMade, splitPieces }: { slot: string; choice: "A" | "B"; clipMade: boolean; splitPieces: string[] }) {
  const [picked, setPicked] = useState<"A" | "B">(choice);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const name = `alert-${slot}`;
  return (
    <fieldset className="mt-2 rounded-lg border border-[#b3261e]/30 bg-white/70 p-3 text-[#3a1210]" data-alert-choice={slot}>
      <legend className="px-1 text-sm font-bold">Until Recorded, Play:</legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="radio" name={name} value="A" checked={picked === "A"} onChange={() => setPicked("A")} className="mt-1" />
        <span>
          <b>New computer voice</b> (default): the new words, in the computer voice.
          {picked === "A" && !clipMade && <span className="block text-xs text-muted">Said live for now (it sounds the same).</span>}
        </span>
      </label>
      <label className="mt-2 flex items-start gap-2 text-sm">
        <input type="radio" name={name} value="B" checked={picked === "B"} onChange={() => setPicked("B")} className="mt-1" />
        <span>
          <b>Split recordings</b>: the recorded pieces, with the number filled in by itself.
          {splitPieces.length > 0 && <span className="block text-xs text-muted">Pieces to record are on the Recording text list, under Split recordings.</span>}
        </span>
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-dark"
          disabled={pending || picked === choice}
          onClick={() => start(async () => setMsg(await recordingAlertChoiceAction(slot, picked)))}
        >
          {pending ? "Saving..." : "Save Choice"}
        </button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</span>}
      </div>
    </fieldset>
  );
}
