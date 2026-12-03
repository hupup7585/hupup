/**
 * MN-06 (owner options, Dec 3, 2026): the older item-taken lines on key 2 (the nearest days for the item). Setting
 * takenOldSlots:
 *  - "as_today" (the starting value): these lines play as today (in the computer voice while they wait for approval);
 *  - "retire": they are shown "Not Used" in the Recordings library and never played; the newer approved line that
 *    replaces each one plays instead;
 *  - "fallback": the newer line plays when it has a recording, else the older one.
 *
 * What the code holds today (checked Dec 3, 2026): Abraham's Nov 30 approved item-taken lines (taken_smaller,
 * taken_larger_after, taken_larger_only, taken_no_larger and the shared endings taken_choose_press1 and 2) replace only
 * the key 1 lines taken_size_down and taken_size_up, which are already retired. No approved line replaces the five key 2
 * lines yet: they are still the only lines on the nearest-date screen. So each replacement below is empty, and "retire"
 * is refused (Admin cannot publish it) until every older line has a replacement, or the screen would play no choices.
 * Fill a replacement here when Abraham approves the newer key 2 line; it must take the same changing parts.
 */
export const TAKEN_OLD_SLOTS = ["taken_day_before", "taken_day_after", "taken_day_after_only", "taken_nearest_before", "taken_nearest_after"] as const;
export type TakenOldSlot = (typeof TAKEN_OLD_SLOTS)[number];
export const TAKEN_REPLACEMENTS: Readonly<Record<TakenOldSlot, string | null>> = {
  taken_day_before: null,
  taken_day_after: null,
  taken_day_after_only: null,
  taken_nearest_before: null,
  taken_nearest_after: null,
};

export const TAKEN_OLD_MODES = ["as_today", "retire", "fallback"] as const;
export type TakenOldMode = (typeof TAKEN_OLD_MODES)[number];
export const takenOldModeOf = (v: unknown): TakenOldMode => ((TAKEN_OLD_MODES as readonly string[]).includes(String(v)) ? (v as TakenOldMode) : "as_today");
export const isTakenOldSlot = (k: string): k is TakenOldSlot => (TAKEN_OLD_SLOTS as readonly string[]).includes(k);

/** The line to play for an older item-taken line under this answer (null: nothing plays). */
export function takenSlotToPlay(old: TakenOldSlot, mode: TakenOldMode, hasRecording: (slot: string) => boolean, map: Readonly<Record<string, string | null>> = TAKEN_REPLACEMENTS): string | null {
  const next = map[old] ?? null;
  if (mode === "retire") return next;
  if (mode === "fallback") return next && hasRecording(next) ? next : old;
  return old;
}

/** The older lines shown "Not Used" in the Recordings library (only under "retire"). */
export function takenNotUsed(mode: TakenOldMode): ReadonlySet<string> {
  return new Set(mode === "retire" ? TAKEN_OLD_SLOTS : []);
}

export const TAKEN_RETIRE_REFUSAL =
  "Retire cannot be turned on yet: no approved line replaces the older item-taken lines on key 2 (the nearest days), so callers would hear no choices. It unlocks when Abraham approves the newer lines. Nothing changed.";
/** The refusal for publishing this answer, or null when it may be published. */
export function takenOldRefusal(value: unknown, map: Readonly<Record<string, string | null>> = TAKEN_REPLACEMENTS): string | null {
  return value === "retire" && TAKEN_OLD_SLOTS.some((k) => !map[k]) ? TAKEN_RETIRE_REFUSAL : null;
}
