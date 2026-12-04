import crypto from "node:crypto";

/**
 * Recording Studio item 17: the hall list helper. Builds the full hall list and each letter's list from the Admin halls
 * (the Directory entries that are halls), shows which lists need making again after a hall is added, removed or
 * renamed, and keeps every hall's key number when another hall is cut.
 *
 * Today the phone numbers the full list by alphabetical place (removing a hall moves the ones after it). Stable key
 * numbers are used on the phone only while the Owner's switch hallStableKeysOn is on (Off today).
 * The list words are built from the existing line "For {hall}, press {key}." (hall_press, still waiting for Abraham).
 */
export type Hall = { id: number; lastName: string };
export type HallKeys = Record<string, number>; // hall id -> key number (1 to 99)
export const HALL_KEY_MAX = 99;

export function cleanHallKeys(raw: unknown): HallKeys {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = raw.trim() ? JSON.parse(raw) : {}; } catch { return {}; } }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: HallKeys = {};
  const used = new Set<number>();
  for (const [id, n] of Object.entries(v as Record<string, unknown>)) {
    const k = Number(n);
    if (/^\d+$/.test(id) && Number.isInteger(k) && k >= 1 && k <= HALL_KEY_MAX && !used.has(k)) { out[id] = k; used.add(k); }
  }
  return out;
}

/**
 * Every hall's key: a hall that had one keeps it; a new hall gets the lowest free number (in alphabetical order); a
 * removed hall's number is free again but nobody else moves.
 */
export function assignHallKeys(halls: Hall[], saved: HallKeys): HallKeys {
  const ids = new Set(halls.map((h) => String(h.id)));
  const out: HallKeys = {};
  const used = new Set<number>();
  for (const [id, k] of Object.entries(saved)) if (ids.has(id) && !used.has(k)) { out[id] = k; used.add(k); }
  let next = 1;
  for (const h of [...halls].sort((a, b) => a.lastName.localeCompare(b.lastName) || a.id - b.id)) {
    if (out[String(h.id)]) continue;
    while (used.has(next)) next++;
    if (next > HALL_KEY_MAX) break;
    out[String(h.id)] = next;
    used.add(next);
  }
  return out;
}

/** The two-digit key as the phone says it ("0 7"), the same way as today's full list. */
export const spokenKey = (n: number) => String(n).padStart(2, "0").split("").join(" ");
export const firstLetter = (name: string) => (name.toUpperCase().replace(/[^A-Z]/g, "")[0] ?? "#");

export type HallList = { id: string; title: string; lines: string[]; text: string; fingerprint: string };

/** The full list (two-digit keys; stable numbers when given) and one list per first letter (keys 1 to 9 in order). */
export function buildHallLists(halls: Hall[], keys: HallKeys | null): HallList[] {
  const sorted = [...halls].sort((a, b) => a.lastName.localeCompare(b.lastName) || a.id - b.id);
  const line = (hall: string, key: string) => `For ${hall}, press ${key}.`;
  const fp = (lines: string[]) => crypto.createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
  const fullRows = sorted.map((h, i) => ({ h, n: keys?.[String(h.id)] ?? i + 1 })).sort((a, b) => a.n - b.n);
  const full = fullRows.map(({ h, n }) => line(h.lastName, spokenKey(n)));
  const out: HallList[] = [{ id: "full", title: "Full Hall List", lines: full, text: full.join(" "), fingerprint: fp(full) }];
  const letters = [...new Set(sorted.map((h) => firstLetter(h.lastName)))].sort();
  for (const L of letters) {
    const these = sorted.filter((h) => firstLetter(h.lastName) === L);
    const lines = these.slice(0, 9).map((h, i) => line(h.lastName, String(i + 1)));
    out.push({ id: `letter-${L}`, title: `Halls Starting with ${L}`, lines, text: lines.join(" "), fingerprint: fp(lines) });
  }
  return out;
}

/** Which lists changed since they were last made (built = list id -> fingerprint when made). */
export function listsNeedingRebuild(lists: HallList[], built: Record<string, string>): { id: string; title: string; why: "new" | "changed" }[] {
  return lists.flatMap((l): { id: string; title: string; why: "new" | "changed" }[] => (!built[l.id] ? [{ id: l.id, title: l.title, why: "new" }] : built[l.id] !== l.fingerprint ? [{ id: l.id, title: l.title, why: "changed" }] : []));
}

export function cleanBuilt(raw: unknown): Record<string, string> {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = raw.trim() ? JSON.parse(raw) : {}; } catch { return {}; } }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k, x]) => /^(full|letter-[A-Z#])$/.test(k) && typeof x === "string" && /^[0-9a-f]{16}$/.test(x))) as Record<string, string>;
}

/** For the phone (switch on only): the halls with their stable key numbers, in key order. */
export function hallsWithKeys<T extends Hall>(halls: T[], keys: HallKeys): { hall: T; key: number }[] {
  const k = assignHallKeys(halls, keys);
  return halls.map((h) => ({ hall: h, key: k[String(h.id)] })).filter((x) => x.key).sort((a, b) => a.key - b.key);
}
