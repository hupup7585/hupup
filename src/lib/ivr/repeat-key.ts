/*
 * Phone idea #2, repeat the last line (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): one key on every
 * screen plays the screen again. Admin "phoneRepeatKey" ("off" = today; "#", "0", "7", "8" or "9"), never on a
 * screen that already uses that key, never on a payment or cart-adding step, and at most "phoneRepeatMax" times in a
 * row (1 to 5). Admin "phoneRepeatHint": "off" (today) or "menu" (the main menu says the draft line repeat_hint once).
 *
 * How: a screen's single-key wait carries its own address (rp) and a count (rn); the key step that gets the repeat key
 * sends the call back to that address. Nothing is saved per step, so no step gets slower.
 */
import { SCREENS, screenForChoice } from "./screens";

export const REPEAT_KEYS = ["#", "0", "7", "8", "9"] as const;

export function repeatKey(s: Record<string, unknown>): string | null {
  const k = String(s.phoneRepeatKey ?? "off");
  return (REPEAT_KEYS as readonly string[]).includes(k) ? k : null;
}
export function repeatMax(s: Record<string, unknown>) {
  const n = Math.round(Number(s.phoneRepeatMax ?? 3));
  return Number.isFinite(n) && n >= 1 && n <= 5 ? n : 3;
}
/** The spoken key name for the hint line. */
export const repeatKeyWords = (k: string) => (k === "#" ? "pound" : k);

/** The screen this key step belongs to, when the repeat key is free there (the screen does not use it). */
export function repeatFree(action: string, query: URLSearchParams, key: string): boolean {
  const screen = screenForChoice(action, query);
  // the main menu has its own repeat (star) and keys added at run time (extensions, order status): never there
  if (!screen || screen === "menu" || !SCREENS[screen]) return false;
  return !SCREENS[screen].keys.includes(key);
}

const esc = (u: string) => u.replace(/&/g, "&amp;");
const unesc = (u: string) => u.replace(/&amp;/g, "&");

/**
 * Adds the screen's own address to each one-key wait in the reply (only for a listed screen that is not a payment or
 * cart-adding step). A "#" repeat key needs "#" to arrive as a key, so those waits stop finishing on "#".
 */
export function addRepeat(xml: string, opts: { base: string; action: string; query: URLSearchParams; key: string; count: number; noRepeat: boolean }): string {
  if (opts.noRepeat || opts.action === "menu" || !SCREENS[opts.action]) return xml;
  const q = new URLSearchParams(opts.query);
  for (const p of ["rp", "rn", "ks", "nk", "rt"]) q.delete(p);
  const self = `${opts.base}/api/voice/${opts.action}${q.toString() ? `?${q}` : ""}`;
  return xml.replace(/<Gather ([^>]*)>/g, (tag, attrs: string) => {
    if (!/numDigits="1"/.test(attrs)) return tag;
    const m = attrs.match(/action="([^"]*)"/);
    if (!m) return tag;
    const a = unesc(m[1]);
    if (!repeatFree(a.split("?")[0].split("/").pop() ?? "", new URLSearchParams(a.split("?")[1] ?? ""), opts.key)) return tag;
    const extra = `rp=${encodeURIComponent(self)}&rn=${opts.count}`;
    const next = a.includes("?") ? a.replace("?", `?${extra}&`) : `${a}?${extra}`;
    let out = attrs.replace(m[0], `action="${esc(next)}"`);
    if (opts.key === "#") out = out.replace(/finishOnKey="#"/, 'finishOnKey=""');
    return `<Gather ${out}>`;
  });
}

/**
 * At a key step: the address to replay (the repeat key pressed on a screen that does not use it, under the limit), or
 * null. The rp and rn values are taken off the query either way, so the step itself never sees them.
 */
export function repeatTarget(input: { action: string; query: URLSearchParams; digits: string }, s: Record<string, unknown>, base: string): { url: string; count: number } | null {
  const rp = input.query.get("rp");
  const rn = Number(input.query.get("rn") ?? 0);
  input.query.delete("rp");
  input.query.delete("rn");
  const key = repeatKey(s);
  if (!rp || !key || input.digits !== key) return null;
  if (!rp.startsWith(`${base}/api/voice/`)) return null; // only our own steps
  if (!repeatFree(input.action, input.query, key)) return null;
  if (rn >= repeatMax(s)) return null;
  const u = new URL(rp);
  u.searchParams.set("rn", String(rn + 1));
  return { url: u.toString(), count: rn + 1 };
}
