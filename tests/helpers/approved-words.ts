import { DRAFT_WORDS, NEW_PLAN_WORD_GROUPS, type DraftWordsId, type NewPlanWordGroup } from "@/lib/draft-words";
import { SETTING_DEFAULTS } from "@/lib/settings";

/** Settings with every line of a new plan word group approved (the approved copy = the draft default, or the words given). */
export function approvedAll(group: NewPlanWordGroup, words: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of NEW_PLAN_WORD_GROUPS[group]) {
    const d = DRAFT_WORDS[`${group}${f[0].toUpperCase()}${f.slice(1)}` as DraftWordsId];
    out[d.approvedKey] = words[f] ?? String((SETTING_DEFAULTS as Record<string, unknown>)[d.draftKey]);
  }
  return out;
}
