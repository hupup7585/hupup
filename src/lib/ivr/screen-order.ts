import { PROMPTS, type PromptKey } from "@/lib/ivr/prompts";
import { SCREENS, screenArea, screenLabel } from "@/lib/ivr/screens";
import { SCREEN_EXPLANATIONS } from "@/lib/ivr/screen-explanations";
import { layoutIdFor } from "@/lib/ivr/menu-editor";

/**
 * Phone screens in the order a caller reaches them (Abraham's new plan, Dec 2, 2026, section 3A item 2): the extensions
 * in main-menu key order, and inside each one the screens in the order the call flow reaches them (the order
 * src/lib/ivr/screens.ts lists them, which follows src/lib/ivr/flow.ts), with the bookings steps in the plan's order.
 * Admin only: nothing here changes what a caller hears.
 */
export const AREA_ORDER = [
  "Main menu",
  "Key 1: Bookings",
  "Key 2: Instructions",
  "Key 6: Learn about our rentals",
  "Key 7: Hours",
  "Key 8: Catalog",
  "Texts to the caller (every flow)",
  "Voicemail (every box) and Key 9",
  "Wrong key, hold and timeouts",
] as const;

/** Screens whose own first line puts them under the wrong extension in the list. */
const AREA_OVERRIDE: Record<string, string> = { book: "Key 1: Bookings", hours: "Key 7: Hours", "vma-charge": "Voicemail (every box) and Key 9" };

/** The bookings steps in the plan's order (3A item 2); screens not named here follow in code order. */
const BOOKINGS_ORDER = [
  "book", "resume", "resume-added", "cats", "category", "balloons", "balloon-key", "balloon", "product", "date", "date-ask", "closed-offer",
  "booked", "added-second", "added-menu", "ocean", "taken-size", "nearest-date", "cart", "remove", "remove-qty", "cs-closed",
];

export function areaOf(id: string): string {
  return AREA_OVERRIDE[id] ?? screenArea(id);
}

/** Every screen grouped by extension, in caller order. */
export function screensInCallerOrder(ids: readonly string[] = Object.keys(SCREENS)): [string, string[]][] {
  const code = Object.keys(SCREENS);
  const rank = (id: string) => {
    const b = BOOKINGS_ORDER.indexOf(id);
    return b >= 0 ? b : BOOKINGS_ORDER.length + code.indexOf(id);
  };
  const areas = new Map<string, string[]>();
  for (const id of ids) areas.set(areaOf(id), [...(areas.get(areaOf(id)) ?? []), id]);
  const areaRank = (a: string) => {
    const i = (AREA_ORDER as readonly string[]).indexOf(a);
    return i >= 0 ? i : AREA_ORDER.length;
  };
  return [...areas.entries()]
    .sort(([a], [b]) => areaRank(a) - areaRank(b) || a.localeCompare(b))
    .map(([a, list]) => [a, [...list].sort((x, y) => rank(x) - rank(y))]);
}

/** Every word the screen shows or says: its plain name, code name, explanation and the text of each line. */
function haystack(id: string): string {
  const lines = (SCREENS[id]?.lines ?? []).map((k) => (k in PROMPTS ? String((PROMPTS[k as PromptKey] as { text?: string }).text ?? "") : k));
  return [screenLabel(id), id, SCREEN_EXPLANATIONS[id]?.what ?? "", ...lines].join(" ").toLowerCase();
}

/** Search by plain name, code name, or any word the screen says (every word must match, any order). */
export function searchScreens(q: string, ids: readonly string[] = Object.keys(SCREENS)): string[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...ids];
  return ids.filter((id) => {
    const h = haystack(id);
    return words.every((w) => h.includes(w));
  });
}

/** New plan 3A item 5: whether this screen has draft changes not on the phone line yet (its own id or its menu layout). */
export function screenHasDraft(id: string, changed: readonly string[]): boolean {
  return changed.includes(id) || changed.includes(layoutIdFor(id));
}

/**
 * New plan 3F item 10: a line's words changed after its recording was made (the recording keeps the words it was made
 * from). Spaces and letter case do not count; a recording with no saved words is never flagged.
 */
export function textChangedSinceRecording(current: string | null | undefined, recordedWords: string | null | undefined): boolean {
  if (!recordedWords || !current) return false;
  const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(current) !== norm(recordedWords);
}
