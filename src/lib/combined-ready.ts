import { MENU_COMBOS, PROMPTS, wholeCurrent, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";

/**
 * New plan 3C item 8 (Abraham, Dec 2, 2026), built around the open question: Hark makes each combined recording by
 * joining the approved line recordings, and uploads it only after Abraham's literal y. This list shows, for every
 * combined slot, whether it can be made now (every line it covers has a recording), what is missing, and whether one
 * is already in use or out of date. Admin only and read-only: nothing here makes, uploads or turns on a recording.
 */
export type CombinedStatus = "in-use" | "out-of-date" | "ready" | "missing";
export const COMBINED_STATUS_LABEL: Record<CombinedStatus, string> = {
  "in-use": "In Use",
  "out-of-date": "Out of Date (Separate Lines Play)",
  ready: "Ready to Make (Waiting for Abraham's Y)",
  missing: "Missing Line Recordings",
};

export type CombinedRow = { id: string; slot: string; lines: { key: string; label: string; recorded: boolean }[]; missing: string[]; status: CombinedStatus };

/** The line slots a combined recording covers, in order (pauses are silence; "star" is the shared go-back line). */
export function comboLines(id: string): string[] {
  return (MENU_COMBOS[id] ?? []).filter((p) => p !== "pause" && !p.startsWith("pause:")).map((p) => (p === "star" ? "book_back" : p));
}

export function combinedReadiness(overrides: PromptOverrides): CombinedRow[] {
  return Object.keys(MENU_COMBOS).map((id) => {
    const slot = `whole_${id}`;
    const lines = comboLines(id).map((key) => ({
      key,
      label: (PROMPTS as Record<string, { label?: string }>)[key]?.label ?? key,
      recorded: overrides[key as PromptKey]?.recordingId != null,
    }));
    const missing = lines.filter((l) => !l.recorded).map((l) => l.key);
    const chosen = overrides[slot as PromptKey]?.recordingId != null;
    const status: CombinedStatus = chosen ? (wholeCurrent(id, overrides) ? "in-use" : "out-of-date") : missing.length ? "missing" : "ready";
    return { id, slot, lines, missing, status };
  });
}
