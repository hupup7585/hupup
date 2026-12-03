import { PROMPTS, promptAudio, promptRecordable, promptText, promptWaiting, type PromptDef, type PromptKey, type PromptOverrides } from "@/lib/ivr/prompts";

/**
 * TTS fallback (Abraham, Wednesday, December 2, 2026, 11:54 PM ET): every hotline line whose wording he approved but
 * which has no uploaded recording yet plays in the live voice (Puck) now; an upload replaces it slot by slot with no
 * code change. Draft wording stays off unless the Owner turns on "Play Draft Wording by TTS" (ttsDraftWording, off).
 * Lines with changing parts (names, dates, amounts) are not in this list: they are said live as before.
 */
export type TtsState = "tts" | "recorded" | "draft" | "retired";
export type TtsRow = { key: string; label: string; group: string; text: string; state: TtsState };

export function ttsFallbackList(overrides: PromptOverrides, retired: Set<string> = new Set()): TtsRow[] {
  return (Object.keys(PROMPTS) as PromptKey[])
    .filter((k) => promptRecordable(k))
    .map((k) => {
      const def = PROMPTS[k] as PromptDef;
      const state: TtsState = retired.has(k) ? "retired" : promptAudio(overrides, k) ? "recorded" : promptWaiting(overrides, k) ? "draft" : "tts";
      return { key: k, label: def.label, group: def.group, text: promptText(overrides, k), state };
    });
}

export function ttsCounts(rows: TtsRow[]) {
  const n = (s: TtsState) => rows.filter((r) => r.state === s).length;
  return { tts: n("tts"), recorded: n("recorded"), draft: n("draft"), retired: n("retired") };
}
