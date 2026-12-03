import { MENU_COMBOS } from "@/lib/ivr/prompts";
import { applyLayout, defaultLayout, parseEditor, type Editor } from "@/lib/ivr/menu-editor";
import { SCREENS, screenLabel } from "@/lib/ivr/screens";

/**
 * Stuck-caller checks (Abraham's new plan, Dec 2, 2026, section 3J item 3): Admin warns before a change that would
 * leave a caller stuck, and Make Live refuses it. A key that goes to a screen that does not exist is already refused
 * by src/lib/screen-keys.ts. This adds:
 *  - a screen with no lines: every line of a menu turned off, so the caller hears silence;
 *  - a screen with no way out: the main menu (where star repeats instead of going back) with every key 0 to 9 set to
 *    only play lines or go back, so a caller can never reach a person, a booking or voicemail;
 *  - a loop with no key: a key whose "play lines" list is empty would replay the same screen at once (also refused as
 *    a key problem; listed here so the screen page explains it as a loop).
 * Pure: no database. Star and pound stay as built, so every other screen always has star as a way out.
 */
/** critical (MN-07): a loop or a main menu with no way out; a silent screen is not critical. */
export type StuckProblem = { screen: string; problem: string; critical?: boolean };

const SPOKEN = (part: string) => part !== "pause" && part !== "star" && !part.startsWith("pause:");

export function stuckProblems(raw: Editor): StuckProblem[] {
  const e = parseEditor(raw); // the same cleaning the phone line uses (a stored draft may hold stray values)
  const out: StuckProblem[] = [];
  // 1. No lines: the layout plays no line at all (pauses and the star line do not count)
  for (const [id, layout] of Object.entries(e?.layouts ?? {})) {
    const parts = MENU_COMBOS[id] ?? defaultLayout(id).map((l) => l.ref);
    if (!layout?.length || !parts.length) continue;
    const run = applyLayout(layout, parts).filter(SPOKEN);
    if (run.length === 0) out.push({ screen: id, problem: `${screenLabel(id)} would play no line at all (every line is off), so callers would hear silence. Turn at least one line on.` });
  }
  // 2. No way out on the main menu: every key 0 to 9 only plays lines or goes back
  const menuKeys = (e?.keys?.menu ?? []).filter((k) => k.on);
  const digits = "0123456789".split("");
  if (digits.every((d) => menuKeys.some((k) => k.key === d && (k.action.type === "play" || k.action.type === "back" || k.action.type === "hangup")))) {
    out.push({ screen: "menu", critical: true, problem: "Every key on the main menu only plays lines, goes back or hangs up, so a caller could never book, reach a person or leave a message. Give at least one key a way out." });
  }
  // 3. Loop with no key: "play lines" with nothing to play replays the same screen at once
  for (const [screen, list] of Object.entries(e?.keys ?? {})) {
    for (const k of list ?? []) {
      if (k.on && k.action.type === "play" && !k.action.lines.length) out.push({ screen, critical: true, problem: `${screenLabel(screen)} key ${k.key} plays nothing and comes straight back to the same screen (a loop). Choose a line to play.` });
    }
  }
  // 4. The Owner's own screens (new plan 9C item 19): one that is on must play at least one line
  for (const [oid, o] of Object.entries(e.own ?? {})) {
    if (o.on && !(e.extra[`own:${oid}`] ?? []).some((l) => l.on)) out.push({ screen: `own:${oid}`, problem: `Your screen ${o.name} would play no line at all, so callers would hear silence. Turn at least one line on, or turn the screen off.` });
  }
  // Only screens that exist (an old stored layout for a removed screen is ignored by the phone line too)
  return out.filter((p) => p.screen in SCREENS || p.screen in MENU_COMBOS || p.screen.startsWith("own:"));
}

/*
 * MN-07 (owner options, Dec 3, 2026): what Make Live does with an unsafe screen edit (setting screenSafetyMode).
 *  - "block" (the starting value, today): Make Live refuses every problem above and every key that does not work;
 *  - "block_critical": Make Live refuses only a loop with no way out (a key that plays nothing, a main menu with no way
 *    out) and a key to a screen that is missing or deleted; a silent screen is only warned about;
 *  - "warn": the screen page warns and Make Live goes ahead for the problems above and keys to a missing screen (a key
 *    that plays nothing is a loop: governed the same way, though saving such a key is still refused on the page).
 * Every other key that does not work (an archived item, a removed recording, an extension that does not ring) is
 * refused in every answer, as today. On the phone line a key to a missing screen goes to the main menu.
 */
export const SCREEN_SAFETY_MODES = ["block", "block_critical", "warn"] as const;
export type ScreenSafetyMode = (typeof SCREEN_SAFETY_MODES)[number];
export const screenSafetyModeOf = (v: unknown): ScreenSafetyMode => ((SCREEN_SAFETY_MODES as readonly string[]).includes(String(v)) ? (v as ScreenSafetyMode) : "block");
type KeyProblem = { screen: string; key: string; problem: string };
/** A broken key that points at a screen (a missing or deleted screen, or one of the Owner's screens removed since), or
 *  one that plays nothing (the loop above, which is also a key problem): the ones this setting governs. */
export const isMissingScreenKey = (e: Editor, b: { screen: string; key: string }) =>
  (parseEditor(e)?.keys?.[b.screen] ?? []).some((k) => k.key === b.key && (k.action.type === "screen" || (k.action.type === "play" && !k.action.lines.length)));

/** What Make Live refuses under this answer: the stuck problems and broken keys that block, and those only warned. */
export function safetySplit(e: Editor, stuck: StuckProblem[], broken: KeyProblem[], mode: ScreenSafetyMode) {
  const screenKey = (b: KeyProblem) => isMissingScreenKey(e, b);
  const blockStuck = mode === "block" ? stuck : mode === "block_critical" ? stuck.filter((p) => p.critical) : [];
  const blockKeys = mode === "block" ? broken : broken.filter((b) => !screenKey(b) || mode === "block_critical");
  return {
    blockStuck,
    blockKeys,
    warnStuck: stuck.filter((p) => !blockStuck.includes(p)),
    warnKeys: broken.filter((b) => !blockKeys.includes(b)),
  };
}
