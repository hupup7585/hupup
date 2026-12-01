import { getSettings } from "@/lib/settings";
import { recordingFlags, type RecordingFlag } from "@/lib/recording-flags";
import { splitParts } from "@/lib/recording-flag-play";
import RecordingAlertChoice from "@/components/staff/RecordingAlertChoice";

/**
 * "We need to change the following recording(s):" (Abraham, Nov 29, 2026, 3:40 PM; simple English, 8:10 PM: short,
 * clear, professional; no slot codes, box numbers, "#1", "..." or "Why:" in the main view). Each line:
 *   heading: the line's plain name
 *   Now says / Should say (a changing value shows as {price}, {minutes}...)
 *   Record N pieces: each piece's words (the value plays by itself between them)
 *   Until recorded: what callers hear meanwhile
 *   Details (small gray): the slot codes
 * Shown on every Admin page for the Owner until each new recording is uploaded.
 */

/** "Box 146: payment link sent" -> "Payment link sent"; "Whole menu: Box 12a: the categories menu (plays ...)" -> "The categories menu (whole menu)". */
export function plainName(label: string | null | undefined, fallback: string) {
  let t = String(label ?? "").trim() || fallback;
  const whole = /^Whole menu:\s*/i.test(t);
  t = t.replace(/^Whole menu:\s*/i, "");
  t = t.replace(/\s*\((plays|every|Abraham|Nov|Hark)[^)]*\)\s*$/i, "");
  t = t.replace(/^Box\s+\w+(\s+[a-z ]+\d+)?\s*[.:]\s*/i, "");
  t = t.replace(/\s+/g, " ").trim();
  if (!t) t = fallback;
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return whole ? `${t} (whole menu)` : t;
}

export type AlertView = { slot: string; name: string; nowSays: string | null; shouldSay: string | null; pieces: string[]; valueBetween: string | null; until: string; codes: string[]; choice: "A" | "B"; clipMade: boolean; canChoose: boolean };

/** What the alert shows for one line (kept separate so it can be tested). */
export function alertView(slot: string, fs: RecordingFlag[], pieceTexts: Map<string, string>): AlertView {
  const f = fs[fs.length - 1];
  const textChanged = f.source === "text:changed";
  const keys = textChanged ? (f.pieces ?? [slot]) : [slot];
  const wholeLine = keys.length === 1 && keys[0] === slot;
  const pieces = wholeLine ? [] : keys.map((k) => pieceTexts.get(k) ?? k);
  const shouldSay = f.shouldSay ?? f.newWords ?? null;
  const blank = /\{([a-z]+)\}/i.exec(shouldSay ?? "")?.[1]?.toLowerCase();
  const valueBetween = blank && pieces.length > 1 ? (blank === "price" ? "the price" : blank === "date" ? "the date" : blank === "item" ? "the item" : "the number") : null;
  const choice = f.choice ?? "A";
  const until = textChanged
    ? f.playable === false
      ? "The computer voice says the parts that are not recorded yet."
      : "The computer voice says the new words."
    : choice === "B"
      ? "The recorded pieces play, and the number fills in by itself."
      : "The computer voice says the new words.";
  const split = !textChanged ? (splitParts(slot, f.oldWords, f.newWords, f.source, f.toRaw ?? f.to) ?? []).flatMap((p) => ("key" in p ? [p.key] : [])) : [];
  return {
    slot,
    name: plainName(f.slotLabel, slot),
    nowSays: f.oldWords ?? null,
    shouldSay,
    pieces,
    valueBetween,
    until,
    codes: [...new Set([slot, ...keys, ...split])],
    choice,
    clipMade: Boolean(f.clipId),
    canChoose: !textChanged && Boolean(f.newWords),
  };
}

const bySlotFlags = (all: RecordingFlag[], slot: string) => all.filter((f) => f.slot === slot);

export default async function RecordingFlagsBanner({ choices = false }: { choices?: boolean }) {
  await (await import("@/lib/recording-flags")).syncTextFlagsSoon();
  const settings = await getSettings();
  const all = recordingFlags(settings as never);
  if (!all.length) return null;
  // the value each whole recording was made with (setting recordingValues; Abraham, Nov 30, 2026, 10:17 PM ET)
  const { recordingValues, valueKey } = await import("@/lib/recording-flags");
  const made = recordingValues(settings as never);
  const madeWith = (slot: string) => [...new Set((bySlotFlags(all, slot)).flatMap((f) => (f.source !== "text:changed" && made[valueKey(f.slot, f.source)] !== undefined ? [f.from] : [])))].join(", ");
  const bySlot = new Map<string, RecordingFlag[]>();
  for (const f of all) bySlot.set(f.slot, [...(bySlot.get(f.slot) ?? []), f]);
  const { currentSlots } = await import("@/lib/slot-status");
  const pieceTexts = new Map((await currentSlots()).map((s) => [s.key, s.text]));
  const views = [...bySlot.entries()].map(([slot, fs]) => alertView(slot, fs, pieceTexts));
  return (
    <div role="alert" className="mb-4 rounded-xl border-2 border-[#b3261e] bg-[#ffe6e4] p-4 text-[#3a1210]" data-recording-flags>
      <p className="font-black text-[#b3261e]" data-recording-alert-heading>{views.length === 1 ? "We need to change the following recording:" : "We need to change the following recordings:"}</p>
      <ul className="mt-3 space-y-4">
        {views.map((v) => (
          <li key={v.slot} className="rounded-lg bg-white/60 p-3 text-sm" data-recording-alert={v.slot}>
            <p className="font-bold">{v.name}</p>
            <dl className="mt-1 space-y-1">
              {v.nowSays && (
                <div><dt className="inline font-semibold">Now Says: </dt><dd className="inline">&ldquo;{v.nowSays}&rdquo;</dd></div>
              )}
              {v.shouldSay && (
                <div><dt className="inline font-semibold">Should Say: </dt><dd className="inline">&ldquo;{v.shouldSay}&rdquo;</dd></div>
              )}
              <div>
                <dt className="inline font-semibold">{v.pieces.length ? `Record ${v.pieces.length} Piece${v.pieces.length > 1 ? "s" : ""}: ` : "Record: "}</dt>
                <dd className="inline">
                  {v.pieces.length ? (
                    <>
                      {v.pieces.map((p, i) => (
                        <span key={i}>{i ? "  " : ""}{i + 1}) &ldquo;{p}&rdquo;</span>
                      ))}
                      {v.valueBetween && <span className="text-muted"> ({v.valueBetween} plays by itself between them)</span>}
                    </>
                  ) : (
                    "the whole line, with the new words."
                  )}
                </dd>
              </div>
              <div><dt className="inline font-semibold">Until Recorded: </dt><dd className="inline">{v.until}</dd></div>
            </dl>
            {choices && v.canChoose && <RecordingAlertChoice slot={v.slot} choice={v.choice} clipMade={v.clipMade} splitPieces={v.codes.filter((c) => c !== v.slot)} />}
            <details className="mt-1 text-xs text-muted">
              <summary className="cursor-pointer">Details</summary>
              Slot{v.codes.length > 1 ? "s" : ""}: {v.codes.join(", ")}
              {madeWith(v.slot) && <span data-recorded-with>. The whole recording was made with: {madeWith(v.slot)} (it plays again when the setting is set back to that)</span>}
            </details>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs">When the new recording is uploaded, it plays and this note goes away.</p>
    </div>
  );
}
