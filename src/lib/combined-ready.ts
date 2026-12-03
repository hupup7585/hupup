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

/**
 * MN-01 (owner options, Dec 3, 2026): how Abraham approves combined recordings for upload (setting
 * combinedUploadApproval). "each" (the starting value, today): his literal y per file. "batch": one y for a listed batch;
 * the page lists each file ready to upload with its screen. A third answer (automatic when every line is ready) is shown
 * locked: it needs Abraham's rule change and is never a choice in the settings list. Nothing here uploads a file.
 */
export type CombinedApproval = "each" | "batch";
export const COMBINED_APPROVAL_OPTIONS: readonly { value: string; label: string; locked: boolean; lockedLabel?: string }[] = [
  { value: "each", label: "Each File Separately (Abraham's Y per File)", locked: false },
  { value: "batch", label: "One Y for a Listed Batch", locked: false },
  { value: "automatic", label: "Automatic When Every Line Is Ready", locked: true, lockedLabel: "Needs Abraham's Rule Change" },
];
export const combinedApprovalOf = (v: unknown): CombinedApproval => (v === "batch" ? "batch" : "each");

export type BatchItem = { id: string; slot: string; fileName: string; screen: string };
/** The files a batch y would cover: every combined slot that can be made now (every line recorded) and is not in use. */
export function combinedBatch(rows: CombinedRow[], screenName: (id: string) => string = (id) => id): BatchItem[] {
  return rows
    .filter((r) => (r.status === "ready" || r.status === "out-of-date") && r.missing.length === 0)
    .map((r) => ({ id: r.id, slot: r.slot, fileName: `${r.slot}.mp3`, screen: screenName(r.id) }));
}
