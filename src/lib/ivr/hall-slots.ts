/*
 * Hall recording slots (Hark for Abraham, Dec 4, 2026, phone line first): the hall search (P28) reads hall names from
 * the Directory, so its recordings come from the Directory too, as the rental names come from the Catalog:
 *  - one slot per hall name ("hall:<id>"), played wherever a hall is named (hall_press, hall_got);
 *  - one whole recording for the full hall list, and one for each short list a letter search gives (per letter, and
 *    per key for one press per letter). A whole slot's key carries a fingerprint of its exact words, so a hall added,
 *    removed or renamed in the Directory makes a new slot and the old recording is never played with wrong words;
 *  - the intro before a list (hall_list_intro, draft) and the read-back confirm (hall_got, then the approved
 *    confirm_ending) are ordinary lines with their own slots.
 */
import { createHash } from "node:crypto";
import { PROMPTS } from "@/lib/ivr/prompts";

export type HallRow = { id: number; firstName: string; lastName: string; phone?: string | null };
type Slot = { key: string; kind: "line" | "piece" | "word" | "letter" | "item"; group: string; label: string; text: string };

/** The Directory entries that are halls: the listed entry numbers, or entries with no first name (and, until the hall
 *  search ways are set, no phone). Alphabetical. */
export function pickHalls<T extends HallRow>(rows: T[], s: Record<string, unknown>): T[] {
  const ids = String(s.lookupHallIds ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number);
  const ways = String(s.hallSearchWays ?? "").toLowerCase().split(/[\s,]+/).some((w) => ["name", "letters", "list", "phone"].includes(w));
  const halls = ids.length ? rows.filter((r) => ids.includes(r.id)) : rows.filter((r) => !r.firstName.trim() && (ways || !r.phone));
  return [...halls].sort((a, b) => a.lastName.localeCompare(b.lastName));
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{([a-z0-9_]+)\}/gi, (_, k) => v[k] ?? "");
/** "For Bais Rochel Paradise, press 0 1." with the hall_press words (Abraham's edited words when given). */
export const hallPressText = (hall: string, key: string, words = PROMPTS.hall_press.text) => fill(words, { hall, key });
/** The full list's keys: two digits, said one by one ("0 1"). */
export const listKey = (i: number) => String(i + 1).padStart(2, "0").split("").join(" ");
/** The slot key for a whole list with exactly these words. */
export const wholeHallKey = (text: string) => `whole_hall:${createHash("sha1").update(text).digest("hex").slice(0, 8)}`;

const ONE_PRESS: Record<string, string> = { a: "2", b: "2", c: "2", d: "3", e: "3", f: "3", g: "4", h: "4", i: "4", j: "5", k: "5", l: "5", m: "6", n: "6", o: "6", p: "7", q: "7", r: "7", s: "7", t: "8", u: "8", v: "8", w: "9", x: "9", y: "9", z: "9" };
const first = (h: HallRow) => h.lastName.toLowerCase().replace(/[^a-z]/g, "")[0] ?? "";

/** Every short list (two to nine halls) a letter search can give: per first letter, and per key (one press). */
export function shortLists<T extends HallRow>(halls: T[]): { label: string; halls: T[] }[] {
  const out: { label: string; halls: T[] }[] = [];
  const add = (label: string, list: T[]) => {
    if (list.length >= 2 && list.length <= 9) out.push({ label, halls: list });
  };
  for (const l of "abcdefghijklmnopqrstuvwxyz") add(`letter ${l.toUpperCase()}`, halls.filter((h) => first(h) === l));
  for (const k of "23456789") add(`key ${k}`, halls.filter((h) => ONE_PRESS[first(h)] === k));
  return out;
}

/** The words of a short list as the hall search says it (one key each, 1 to 9). */
export const shortListText = (halls: HallRow[], words?: string) => halls.map((h, i) => hallPressText(h.lastName, String(i + 1), words)).join(" ");
/** The words of the full list (two-digit keys). */
export const fullListText = (halls: HallRow[], words?: string) => halls.map((h, i) => hallPressText(h.lastName, listKey(i), words)).join(" ");

/** The hall slots for the recording text list. */
export function hallSlots(halls: HallRow[], words?: string): Slot[] {
  const group = "Hall names and lists";
  const out: Slot[] = halls.map((h) => ({ key: `hall:${h.id}`, kind: "item", group, label: `Hall name: ${h.lastName}`, text: h.lastName }));
  if (halls.length >= 2) {
    const t = fullListText(halls, words);
    out.push({ key: wholeHallKey(t), kind: "line", group, label: `Whole list: all ${halls.length} halls (two-digit keys; only while the Directory halls stay the same)`, text: t });
  }
  const seen = new Set(out.map((s) => s.key));
  for (const l of shortLists(halls)) {
    const t = shortListText(l.halls, words);
    const key = wholeHallKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, kind: "line", group, label: `Whole list: the halls for ${l.label} (only while the Directory halls stay the same)`, text: t });
  }
  return out;
}

/** The hall slots from the live Directory and settings (Admin pages and the slot status). */
export async function liveHallSlots(): Promise<Slot[]> {
  const { db, schema } = await import("@/lib/db");
  const { getSettings } = await import("@/lib/settings");
  const rows = await db.select({ id: schema.directoryEntries.id, firstName: schema.directoryEntries.firstName, lastName: schema.directoryEntries.lastName, phone: schema.directoryEntries.phone }).from(schema.directoryEntries);
  return hallSlots(pickHalls(rows, (await getSettings()) as Record<string, unknown>));
}
