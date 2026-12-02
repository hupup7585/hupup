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
export type StuckProblem = { screen: string; problem: string };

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
    out.push({ screen: "menu", problem: "Every key on the main menu only plays lines, goes back or hangs up, so a caller could never book, reach a person or leave a message. Give at least one key a way out." });
  }
  // 3. Loop with no key: "play lines" with nothing to play replays the same screen at once
  for (const [screen, list] of Object.entries(e?.keys ?? {})) {
    for (const k of list ?? []) {
      if (k.on && k.action.type === "play" && !k.action.lines.length) out.push({ screen, problem: `${screenLabel(screen)} key ${k.key} plays nothing and comes straight back to the same screen (a loop). Choose a line to play.` });
    }
  }
  // 4. The Owner's own screens (new plan 9C item 19): one that is on must play at least one line
  for (const [oid, o] of Object.entries(e.own ?? {})) {
    if (o.on && !(e.extra[`own:${oid}`] ?? []).some((l) => l.on)) out.push({ screen: `own:${oid}`, problem: `Your screen ${o.name} would play no line at all, so callers would hear silence. Turn at least one line on, or turn the screen off.` });
  }
  // Only screens that exist (an old stored layout for a removed screen is ignored by the phone line too)
  return out.filter((p) => p.screen in SCREENS || p.screen in MENU_COMBOS || p.screen.startsWith("own:"));
}
