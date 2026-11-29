import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { recordingFlags, type RecordingFlag } from "@/lib/recording-flags";
import { splitParts } from "@/lib/recording-flag-play";
import RecordingAlertChoice from "@/components/staff/RecordingAlertChoice";

/**
 * "We need to change the following recordings:" (Abraham, Nov 29, 2026, 3:40 PM, a system-wide rule; first built Nov
 * 27 as the red "needs a new recording" banner). Every recording slot whose words an Admin setting, price or text made
 * wrong: its slot name, its plain-English name, the words the recording says and the words it should say now. Shown
 * right after saving (Dashboard, every settings page that shows it) and kept on Hotline prompts and the Recording text
 * list until the new recording is uploaded. `choices`: the Owner's A / B choice per slot (on the recordings pages).
 */
export default async function RecordingFlagsBanner({ choices = false }: { choices?: boolean }) {
  const all = recordingFlags((await getSettings()) as never);
  if (!all.length) return null;
  // one row per slot (a slot two settings changed shows once, with each change)
  const bySlot = new Map<string, RecordingFlag[]>();
  for (const f of all) bySlot.set(f.slot, [...(bySlot.get(f.slot) ?? []), f]);
  const slots = [...bySlot.entries()];
  return (
    <div role="alert" className="mb-4 rounded-xl border-2 border-[#b3261e] bg-[#ffe6e4] p-4 text-[#b3261e]" data-recording-flags>
      <p className="font-black" data-recording-alert-heading>{slots.length === 1 ? "We need to change the following recording:" : "We need to change the following recordings:"}</p>
      <ul className="mt-2 space-y-3">
        {slots.map(([slot, fs]) => {
          const f = fs[fs.length - 1];
          const pieces = (splitParts(slot, f.oldWords, f.newWords, f.source, f.toRaw ?? f.to) ?? []).flatMap((p) => ("key" in p ? [p.key] : []));
          return (
            <li key={slot} className="text-sm" data-recording-alert={slot}>
              <div>
                <span className="font-mono font-bold">{slot}</span>
                {f.slotLabel && <span className="font-semibold"> ({f.slotLabel})</span>}
              </div>
              <div className="text-[#3a1210]">
                {fs.map((x) => (
                  <span key={x.source} className="block">Why: the setting &ldquo;{x.label}&rdquo; changed from {x.from} to {x.to}.</span>
                ))}
                <span className="block">
                  <b>Old words:</b> {f.oldWords ? <>&ldquo;{f.oldWords}&rdquo;</> : "not known"}
                </span>
                <span className="block">
                  <b>New words:</b> {f.newWords ? <>&ldquo;{f.newWords}&rdquo;</> : "the system could not work them out (the old value is not in the words); please record this line again with the new value"}
                </span>
              </div>
              {choices && f.newWords && <RecordingAlertChoice slot={slot} choice={f.choice ?? "A"} clipMade={Boolean(f.clipId)} splitPieces={pieces} />}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-sm">
        When a new recording is uploaded for a line, its alert clears by itself and the new recording plays.{" "}
        {!choices && <Link href="/admin/phone/prompts/slots" className="font-bold underline">Open the Recording text list to choose what callers hear meanwhile</Link>}
      </p>
    </div>
  );
}
