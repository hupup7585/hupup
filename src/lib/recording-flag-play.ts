import { numberWords, wordSlotsFor } from "@/lib/spoken-words";

/*
 * What a flagged recording slot plays until its new recording is uploaded (Abraham, Nov 29, 2026, 3:40 PM, a system-
 * wide rule: an Admin setting, price, name, number or text changed something a recording says). The Owner picks, per
 * slot (default A):
 *  A. "New computer voice": a new Google voice clip of the exact new words, in the hotline voice (Puck, normal speed);
 *     until that clip is made, Puck says the new words live.
 *  B. "Split recordings": the line in recorded pieces with the changing value filled in from the number clips
 *     ("within the next" + "twenty five" + "minutes"); a piece with no recording yet is said live by Puck.
 * Kept free of the phone line's own files so both the phone line and Admin can use it.
 */
export type FlagChoice = "A" | "B";
export type SplitPart = { key: string; text: string } | { value: true };
export type PlayPiece = { url: string } | { say: string };
export type FlagForPlay = { slot: string; newWords?: string | null; choice?: FlagChoice; clipId?: number | null; to?: string; source?: string };

/**
 * Split pieces declared for a line (the first use: the payment-link line follows the phone link hold minutes). Each
 * piece is its own recording slot, listed on the Recording text list so Hark can record it. A line not listed here is
 * split around the value as "<slot> before" and "<slot> after" (see splitParts).
 */
export const SPLIT_LINES: Record<string, { original: string; parts: SplitPart[] }> = {
  pay_link_sent: {
    original: "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next ten minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!",
    parts: [
      { key: "piece:pay_link_sent_start", text: "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved" } /* Abraham, Nov 30, 2026, 10:25 PM ET */,
      { key: "piece:within_the_next", text: "within the next" },
      { value: true },
      { key: "piece:minutes", text: "minutes." },
      { key: "piece:pay_link_sent_end", text: "Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!" },
    ],
  },
};

/** How the value is said ("25" -> "twenty five"); a price as "$12" (said from the number clips as dollars). */
export function spokenValue(source: string | undefined, to: string | undefined): string | null {
  const v = String(to ?? "").trim();
  if (!v) return null;
  if ((source ?? "").startsWith("product:")) {
    const d = Number(v) / 100;
    return Number.isFinite(d) ? `$${Number.isInteger(d) ? d : d.toFixed(2)}` : null;
  }
  const n = Number(v);
  if (Number.isInteger(n) && n >= 0 && n < 1000) return numberWords(n).join(" ");
  return null;
}

/** The pieces of a flagged line for option B: the declared split, else the words before and after the new value. */
export function splitParts(slot: string, recordedWords: string | null | undefined, newWords: string | null | undefined, source?: string, to?: string): SplitPart[] | null {
  const declared = SPLIT_LINES[slot];
  if (declared && (!recordedWords || recordedWords.trim() === declared.original)) return declared.parts;
  const value = spokenValue(source, to);
  if (!newWords || !value) return null;
  const i = newWords.indexOf(value);
  if (i < 0) return null;
  const before = newWords.slice(0, i).trim();
  const after = newWords.slice(i + value.length).trim();
  const parts: SplitPart[] = [];
  if (before) parts.push({ key: `split:${slot}:before`, text: before });
  parts.push({ value: true });
  if (after) parts.push({ key: `split:${slot}:after`, text: after });
  return parts;
}

/** The value's number clips ("twenty five" -> word:twenty five), or null when it can't be said from them. */
function valueSlots(source: string | undefined, to: string | undefined): string[] | null {
  const v = String(to ?? "").trim();
  if ((source ?? "").startsWith("product:")) {
    const d = Number(v) / 100;
    return Number.isFinite(d) ? wordSlotsFor(`$${Number.isInteger(d) ? d : d.toFixed(2)}`) : null;
  }
  return /^\d+$/.test(v) ? wordSlotsFor(v) : null;
}

/**
 * What the slot plays now: null when it is not flagged (the usual recording or voice). `clips` are the slots with a
 * recording on the line (slot key -> recording id), `link` makes a recording's play link.
 */
export function flagPlayback(flag: FlagForPlay | undefined, clips: Record<string, number>, link: (id: number) => string, recordedWords?: string | null): PlayPiece[] | null {
  if (!flag || !flag.newWords) return null;
  if ((flag.choice ?? "A") === "A") return flag.clipId ? [{ url: link(flag.clipId) }] : [{ say: flag.newWords }];
  const parts = splitParts(flag.slot, recordedWords, flag.newWords, flag.source, flag.to);
  if (!parts) return [{ say: flag.newWords }];
  const out: PlayPiece[] = [];
  for (const p of parts) {
    if ("key" in p) {
      const id = clips[p.key];
      out.push(id ? { url: link(id) } : { say: p.text });
      continue;
    }
    const words = valueSlots(flag.source, flag.to);
    const said = spokenValue(flag.source, flag.to) ?? String(flag.to ?? "");
    if (!words) {
      out.push({ say: said });
      continue;
    }
    for (const w of words) {
      const id = clips[w];
      out.push(id ? { url: link(id) } : { say: w.replace(/^[a-z]+:/, "").replace(/_/g, " ") });
    }
  }
  return out;
}
