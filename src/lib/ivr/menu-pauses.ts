/**
 * M8 alternative (Owner options, Dec 3, 2026). The decision stays: a plain half-second pause between menu lines. What
 * already exists: the half pause's length for every menu (Phone timing, "Half pause") and a pause after any one line
 * (Phone screens > the screen > a line's pause: half a second, three quarters or one second). Added here: a pause length
 * per menu (setting menuPauseMs, one JSON object of menu -> milliseconds). A menu with no entry (the starting value for
 * every menu) keeps today's half pause. The length is used for every plain pause that menu plays: between its lines,
 * before its go-back line, and between the options of one line.
 */
import { MENU_COMBOS } from "@/lib/ivr/prompts";

/** Every menu that plays its lines with plain pauses (the menuRun names in src/lib/ivr/flow.ts; tested to match). */
export const MENU_RUN_IDS = [
  "addr_house", "addr_outside", "addr_street_menu", "addr_unit", "addr_unit_ask", "addr_zip", "after_hours_closed", "attraction_choice",
  "book_date_prompt", "book_r2", "box108a_ask", "box18_other_date", "cart_key", "catalog_emailed", "catalog_ending", "catalog_menu",
  "catalog_texted", "closed_book_it", "instr_menu", "lookup_intro", "lookup_phone_enter", "product_options", "remove_enter", "text_which",
] as const;
export const isMenuName = (k: string) => (MENU_RUN_IDS as readonly string[]).includes(k) || k in MENU_COMBOS;

export const MENU_PAUSE_MIN = 100;
export const MENU_PAUSE_MAX = 10000;

/** The saved lengths (only whole numbers in range are kept). Never throws. */
export function parseMenuPauses(raw: unknown): Record<string, number> {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      v = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, ms] of Object.entries(v as Record<string, unknown>)) {
    const n = Number(ms);
    if (Number.isInteger(n) && n >= MENU_PAUSE_MIN && n <= MENU_PAUSE_MAX) out[k] = n;
  }
  return out;
}

/** The check for a typed value (All settings): blank, or a JSON object of menu names to milliseconds. */
export function checkMenuPauses(raw: string): string | null {
  if (!raw.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "Write the pauses as a list in braces, for example {\"instr_menu\": 750}, or leave it empty for today's half second.";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "Write the pauses as a list in braces, for example {\"instr_menu\": 750}.";
  for (const [k, ms] of Object.entries(v as Record<string, unknown>)) {
    if (!isMenuName(k)) return `"${k}" is not a menu name. Use a menu name from Phone screens (for example instr_menu).`;
    const n = Number(ms);
    if (!Number.isInteger(n) || n < MENU_PAUSE_MIN || n > MENU_PAUSE_MAX) return `"${k}": a whole number of milliseconds from ${MENU_PAUSE_MIN} to ${MENU_PAUSE_MAX} (500 is half a second).`;
  }
  return null;
}
