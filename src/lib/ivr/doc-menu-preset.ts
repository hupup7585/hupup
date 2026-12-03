/**
 * New plan F4 (b) (Complete Rental System spec 10.1; Abraham's rule Dec 3, 2026, 1:39 PM: conflicts stay as decided,
 * the document's version is built as a one-click choice). The specification's main menu, loaded into the Phone
 * Screens DRAFT only. Callers keep hearing the live Phone Menu v3 until the Owner publishes, and publishing is refused
 * while the main menu words still name the live keys (the new words wait for Abraham's exact approval).
 *
 * Specification: 1 reservations, 2 instructions, 3 our attractions, 4 customer service, 5 issues during a rental,
 * 6 delivery and pickup, 7 hours, 8 schools and organizations, 9 general voicemail, 0 operator.
 * Keys 1, 2, 7 and 0 are the same as live, so the preset sets only 3, 4, 5, 6, 8 and 9, to destinations the live menu
 * already uses (no new screens, lines or boxes).
 */
import type { Editor, KeyDef } from "@/lib/ivr/menu-editor";

export const DOC_MENU_SCREEN = "menu";
export const DOC_MENU_KEYS: readonly KeyDef[] = [
  { key: "3", on: true, action: { type: "screen", target: "learn" } }, // our attractions and services
  { key: "4", on: true, action: { type: "ring", ext: "4" } }, // customer service (line 4)
  { key: "5", on: true, action: { type: "ring", ext: "5" } }, // issues during your rental (line 5)
  { key: "6", on: true, action: { type: "ring", ext: "6" } }, // delivery and pickup (line 6)
  { key: "8", on: true, action: { type: "ring", ext: "8" } }, // schools, corporate events and organizations (line 8)
  { key: "9", on: true, action: { type: "voicemail", box: "9" } }, // general voicemail
];
const PRESET = new Set(DOC_MENU_KEYS.map((k) => k.key));

/** The editor with the specification's keys on the main menu (other main-menu keys the Owner set are kept). Pure. */
export function withDocMenu(e: Editor): Editor {
  const others = (e.keys[DOC_MENU_SCREEN] ?? []).filter((k) => !PRESET.has(k.key));
  return { ...e, keys: { ...e.keys, [DOC_MENU_SCREEN]: [...others, ...DOC_MENU_KEYS.map((k) => ({ ...k, action: { ...k.action } }) as KeyDef)].sort((a, b) => a.key.localeCompare(b.key)) } };
}

/** True when the editor's main menu has the specification's key 3 (our attractions) switched on. */
export function hasDocMenu(e: Editor | null | undefined): boolean {
  return Boolean((e?.keys?.[DOC_MENU_SCREEN] ?? []).some((k) => k.key === "3" && k.on && k.action.type === "screen" && k.action.target === "learn"));
}

/** The live words still say "customer service ..., press 3", so they would send callers to the wrong place. */
export function menuWordsStillLive(mainMenuWords: string): boolean {
  return /customer service[^.]*press 3/i.test(mainMenuWords);
}

export const DOC_MENU_WORDS_PROBLEM =
  "Not published. The draft main menu follows the Rental Specification keys, but the main menu words still say the live keys (customer service, press 3). Change the main menu words on Hotline prompts and approve them first, or discard the draft.";
