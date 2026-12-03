import { heardWords, menuSaysInOrder } from "@/lib/menu-words";
/**
 * New plan 9C item 23 (Abraham, Dec 2, 2026): main-menu key 2 (instructions) and key 6 (learn about our rentals): which
 * recordings play for each attraction type, set on Phone settings (setting phoneAttractionLines, JSON by type key).
 * Blank = today's lines. Only recording slots can be chosen, so every word keeps the draft, approve and version flow
 * in Hotline prompts; a chosen slot still waiting for approval behaves as today (instructions: customer service).
 * The types themselves (1 jumping balloons, 2 laser tag, 3 paddle boats) stay as the recorded key 2 and key 6 menus
 * say them; each type's category is set in Catalog > Item types.
 */
export const ATTRACTION_TYPES = [
  { key: "1", label: "Jumping Balloons", instr: ["instr_balloons"], learn: "learn_balloons" },
  { key: "2", label: "Laser Tag", instr: ["instr_laser_1", "instr_laser_2", "instr_laser_3"], learn: "learn_laser" },
  { key: "3", label: "Paddle Boats", instr: ["instr_paddle"], learn: "learn_paddle" },
] as const;
/** A built-in type ("1", "2", "3") or an added one, c<category id> (9C item 23: add, remove, reorder). */
export type AttractionKey = string;
const isKey = (k: string) => ATTRACTION_TYPES.some((t) => t.key === k) || /^c\d{1,9}$/.test(k);
export type AttractionLines = Partial<Record<AttractionKey, { instr?: string[]; learn?: string }>>;
export const MAX_INSTR_PARTS = 5;

const slot = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,80}$/.test(v) ? v : undefined);

export function parseAttractionLines(text: unknown): AttractionLines {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? "").trim() || "{}");
  } catch {
    raw = {};
  }
  const out: AttractionLines = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw as Record<string, unknown>).filter(isKey)) {
    const t = { key };
    const r = (raw as Record<string, unknown>)[t.key];
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const instr = Array.isArray(x.instr) ? x.instr.map(slot).filter((s): s is string => Boolean(s)).slice(0, MAX_INSTR_PARTS) : [];
    const learn = slot(x.learn);
    if (instr.length || learn) out[t.key] = { ...(instr.length ? { instr } : {}), ...(learn ? { learn } : {}) };
  }
  return out;
}

/** The lines for a type: the Owner's choice, else today's. */
export function attractionLines(settings: Record<string, unknown> | undefined, key: AttractionKey): { instr: string[]; learn: string } {
  const t = ATTRACTION_TYPES.find((x) => x.key === key);
  const own = parseAttractionLines(settings?.phoneAttractionLines)[key] ?? {};
  // an added type has no lines of its own until the Owner chooses them (instructions: customer service; key 6: its items)
  return { instr: own.instr ?? (t ? [...t.instr] : []), learn: own.learn ?? t?.learn ?? "" };
}

/*
 * New plan 9C item 23, the types themselves (Abraham, Dec 2, 2026): add, remove and reorder the attractions on keys 2
 * and 6 (setting phoneAttractionTypes: one per line, 1, 2, 3 or c<category id> for an added one; blank = today's 1, 2,
 * 3). Each menu is one recorded line that says every attraction and its key (key 2: instr_menu, key 6:
 * attraction_choice), so a menu follows the Owner's list only once its words name exactly that list; until then
 * today's three keys stay.
 */
export const ATTRACTION_DEFAULT = ["1", "2", "3"];
export const ATTRACTION_MAX = 9;
export function parseAttractionTypes(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return ATTRACTION_DEFAULT;
  const list = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  return list.length && list.length <= ATTRACTION_MAX && list.every(isKey) ? list : ATTRACTION_DEFAULT;
}
/** What each menu says for a type: key 2 "For jumping balloon instructions, press 1", key 6 "For jumping balloons, press 1". */
const BUILT_IN: Record<string, { i: string; l: string }> = { "1": { i: "jumping balloon instructions", l: "jumping balloons" }, "2": { i: "laser tag", l: "laser tag" }, "3": { i: "paddle boats", l: "paddle boats" } };
export const attractionName = (key: string, m: "i" | "l", names: Record<string, string>) => BUILT_IN[key]?.[m] ?? names[key] ?? key;
const phrase = (key: string, i: number, m: "i" | "l", names: Record<string, string>) => `For ${attractionName(key, m, names)}, press ${i + 1}`;
/** The suggested words for a menu with this list (today's pattern), for Abraham to approve. */
export const attractionMenuWords = (list: string[], m: "i" | "l", names: Record<string, string>) => list.map((k, i) => `${phrase(k, i, m, names)}.`).join(" ");
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The keys in use on a menu: the Owner's list once that menu's heard words name it, else today's three. */
export function attractionMenuKeys(settings: Record<string, unknown> | undefined, m: "i" | "l", heard: string | null, names: Record<string, string>) {
  const list = parseAttractionTypes(settings?.phoneAttractionTypes);
  const live = same(list, ATTRACTION_DEFAULT) || (heard != null && menuSaysInOrder(heard, list.map((k, i) => phrase(k, i, m, names)), phrase(list[list.length - 1], list.length - 1, m, names), list.length));
  const use = live ? list : ATTRACTION_DEFAULT;
  return { list, live, keys: Object.fromEntries(use.map((k, i) => [String(i + 1), k])) as Record<string, string> };
}

/*
 * MN-04 (owner options, Dec 3, 2026): how key 2 and key 6 treat an attraction list the Owner changed (setting
 * attractionMenuWordsMode). Every answer keeps today's three keys while the Owner's list is today's 1, 2, 3.
 *  - "as_today" (the starting value): the Owner's list once the menu line's words say it (its approved words in the
 *    computer voice, or a recording whose words are known), exactly as above.
 *  - "none": an attraction the Owner added (c<category id>) is never offered; the built-in ones follow today's rule.
 *  - "draft_voice": a list with an added attraction and no recording on the menu line: the suggested words (today's
 *    pattern) are read in the computer voice and the keys follow the list, until a recording is chosen. These words
 *    are not approved: off unless the Owner picks this answer.
 *  - "approved_only": the Owner's list only once the menu line has a recording whose words say it (approved and
 *    recorded); approved words in the computer voice alone keep today's three keys.
 */
export const ATTRACTION_WORDS_MODES = ["as_today", "none", "draft_voice", "approved_only"] as const;
export type AttractionWordsMode = (typeof ATTRACTION_WORDS_MODES)[number];
export const attractionWordsModeOf = (v: unknown): AttractionWordsMode => ((ATTRACTION_WORDS_MODES as readonly string[]).includes(String(v)) ? (v as AttractionWordsMode) : "as_today");
const isAdded = (k: string) => /^c\d+$/.test(k);
type MenuLine = { recordingId?: number | null; audioUrl?: string | null; recordedWords?: string | null } | undefined;

export function attractionMenuGate(settings: Record<string, unknown> | undefined, m: "i" | "l", line: MenuLine, text: string, names: Record<string, string>) {
  const mode = attractionWordsModeOf(settings?.attractionMenuWordsMode);
  const recorded = Boolean(line?.recordingId || line?.audioUrl);
  const today = attractionMenuKeys(settings, m, heardWords(line, text), names);
  if (mode === "as_today" || same(today.list, ATTRACTION_DEFAULT)) return { ...today, mode, draftWords: null as string | null };
  if (mode === "none") {
    const builtIn = today.list.filter((k) => !isAdded(k));
    const r = attractionMenuKeys({ ...settings, phoneAttractionTypes: builtIn.join("\n") }, m, heardWords(line, text), names);
    return { ...r, mode, draftWords: null as string | null };
  }
  if (mode === "approved_only") {
    const r = attractionMenuKeys(settings, m, recorded ? line?.recordedWords?.trim() || null : null, names);
    return { ...r, mode, draftWords: null as string | null };
  }
  // draft_voice: only for a list the Owner added to, and only until the menu line has a recording
  if (!today.live && !recorded && today.list.some(isAdded)) {
    return { list: today.list, live: true, keys: Object.fromEntries(today.list.map((k, i) => [String(i + 1), k])) as Record<string, string>, mode, draftWords: attractionMenuWords(today.list, m, names) as string | null };
  }
  return { ...today, mode, draftWords: null as string | null };
}
