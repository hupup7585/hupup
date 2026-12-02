import { parseScreenTiming, type ScreenTiming } from "@/lib/ivr/no-key";
import { SCREENS } from "@/lib/ivr/screens";
import { areaOf } from "@/lib/ivr/screen-order";

/**
 * New plan 3G items 1 and 2 (Abraham, Dec 2, 2026): the Owner edits a screen's own waits on its Phone screens page.
 * This writes Phone Line's existing per-screen list (setting phoneScreenTiming, "screen: wait=8, end=120, ..."), so the
 * phone line reads it exactly as before. Only wait and end change here; a screen's line, ending and endline stay.
 * "Apply to all screens of this kind" sets the same values on every key screen in the same extension (the same group
 * on the Phone screens list). An empty value means the default for all screens.
 */
const ORDER = ["wait", "end", "line", "ending", "endLine"] as const;

export function formatScreenTiming(screens: Record<string, ScreenTiming>): string {
  return Object.entries(screens)
    .filter(([, t]) => ORDER.some((k) => t[k] !== undefined))
    .map(([id, t]) => `${id}: ${ORDER.filter((k) => t[k] !== undefined).map((k) => `${k === "endLine" ? "endline" : k}=${t[k]}`).join(", ")}`)
    .join("\n");
}

/** The key screens of the same kind (same extension group), this one first. */
export function screensOfKind(id: string): string[] {
  const area = areaOf(id);
  return [id, ...Object.keys(SCREENS).filter((x) => x !== id && SCREENS[x].keys.length > 0 && areaOf(x) === area)];
}

export type TimingChange = { wait: number | null; end: number | null };

/** The new list text, or the problem in words. Values out of range are refused, never changed. */
export function withScreenTiming(text: string, ids: readonly string[], change: TimingChange): { text: string; problem: string | null } {
  if (change.wait !== null && (!Number.isInteger(change.wait) || change.wait < 2 || change.wait > 30)) return { text, problem: "Wait for a key: a whole number of seconds from 2 to 30." };
  if (change.end !== null && (!Number.isInteger(change.end) || change.end < 20 || change.end > 600)) return { text, problem: "End the call after: a whole number of seconds from 20 to 600." };
  const parsed = parseScreenTiming(text);
  if (parsed.problem) return { text, problem: `The Phone screen timing list has a problem to fix on All Settings first: ${parsed.problem}` };
  const screens = { ...parsed.screens };
  for (const id of ids) {
    const t: ScreenTiming = { ...(screens[id] ?? {}) };
    if (change.wait === null) delete t.wait;
    else t.wait = change.wait;
    if (change.end === null) delete t.end;
    else t.end = change.end;
    screens[id] = t;
  }
  const out = formatScreenTiming(screens);
  const check = parseScreenTiming(out);
  if (check.problem) return { text, problem: check.problem };
  return { text: out, problem: null };
}
