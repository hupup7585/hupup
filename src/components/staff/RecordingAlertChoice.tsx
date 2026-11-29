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
      <legend className="px-1 text-sm font-bold">Until the new recording is uploaded, callers hear:</legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="radio" name={name} value="A" checked={picked === "A"} onChange={() => setPicked("A")} className="mt-1" />
        <span>
          <b>A. New computer voice</b> (the default). The system makes a new clip of the exact new words in the hotline&rsquo;s computer voice (Puck, the same speed as the other lines) and plays it instead of the old recording.
          {picked === "A" && <span className="block text-xs text-muted">{clipMade ? "The clip is made and playing." : "The clip could not be made yet, so the computer voice says the new words live (it sounds the same)."}</span>}
        </span>
      </label>
      <label className="mt-2 flex items-start gap-2 text-sm">
        <input type="radio" name={name} value="B" checked={picked === "B"} onChange={() => setPicked("B")} className="mt-1" />
        <span>
          <b>B. Split recordings</b>. The line plays as separate recorded pieces, and the changing number is filled in by itself from the number recordings (for example &ldquo;within the next&rdquo; + &ldquo;twenty five&rdquo; + &ldquo;minutes&rdquo;). A piece that is not recorded yet is said in the computer voice until Hark records it.
          {splitPieces.length > 0 && <span className="block text-xs text-muted">Pieces to record: {splitPieces.join(", ")} (on the Recording text list, group &ldquo;Split recordings&rdquo;).</span>}
        </span>
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-dark"
          disabled={pending || picked === choice}
          onClick={() => start(async () => setMsg(await recordingAlertChoiceAction(slot, picked)))}
        >
          {pending ? "Saving..." : "Save choice"}
        </button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</span>}
      </div>
    </fieldset>
  );
}
