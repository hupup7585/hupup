/*
 * Hall recording slots (Abraham, Dec 4, 2026, his approved words; Hark records them in Puck). The hall search (P28) reads
 * hall names from the Directory, so these slots come from the Directory too:
 *  - hall_list_intro "Please select the hall for your event." (a line);
 *  - whole_hall_list: the full list as ONE recording, "For {hall}, press {zero one}." for each hall (keys 01 to 24);
 *  - whole_hall_letter_<letter>: one list per starting letter with one-digit keys ("press one."), a hall alone under
 *    its letter too; a name starting with "The" is under both letters (The Palm Hall: P and T);
 *  - hall_you_chose "You chose {hall}." (the piece hall_you_chose#1 "You chose", then the hall name slot);
 *  - hall_confirm_end "If this is correct, press 1. To choose another hall, press 2." (confirm_ending is not changed);
 *  - hall_address:<Directory number>: "{house number and street}, Monroe." with the number and street type in words;
 *  - hall:<Directory number>: each hall name.
 * The keys are fixed names, so Hark can upload by them. A whole list or address recording plays only while the
 * Directory gives exactly the words it was recorded for (saved with the upload); otherwise the voice says the words.
 */
import { PROMPTS } from "@/lib/ivr/prompts";
import { houseWords, splitHouse } from "@/lib/spoken-address";
import { findStreet } from "@/lib/streets";

export type HallRow = { id: number; firstName: string; lastName: string; phone?: string | null; house?: string; street?: string };
type Slot = { key: string; kind: "line" | "piece" | "word" | "letter" | "item"; group: string; label: string; text: string };

export const WHOLE_HALL_LIST = "whole_hall_list";
export const hallLetterKey = (letter: string) => `whole_hall_letter_${letter.toLowerCase()}`;
export const hallAddressKey = (id: number) => `hall_address:${id}`;

/** The Directory entries that are halls: the listed entry numbers, or entries with no first name (and, until the hall
 *  search ways are set, no phone). Alphabetical. */
export function pickHalls<T extends HallRow>(rows: T[], s: Record<string, unknown>): T[] {
  const ids = String(s.lookupHallIds ?? "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x)).map(Number);
  const ways = String(s.hallSearchWays ?? "").toLowerCase().split(/[\s,]+/).some((w) => ["name", "letters", "list", "phone"].includes(w));
  const halls = ids.length ? rows.filter((r) => ids.includes(r.id)) : rows.filter((r) => !r.firstName.trim() && (ways || !r.phone));
  return [...halls].sort((a, b) => a.lastName.localeCompare(b.lastName));
}

const DIGIT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** A list key in words: the full list "zero one" (two digits), a letter list "one". */
export const listKeyWords = (i: number, full: boolean) => (full ? String(i + 1).padStart(2, "0") : String(i + 1)).split("").map((d) => DIGIT[Number(d)]).join(" ");
/** @deprecated kept for older callers: the full list key as digits ("0 1"). */
export const listKey = (i: number) => String(i + 1).padStart(2, "0").split("").join(" ");

const fill = (t: string, v: Record<string, string>) => t.replace(/\{([a-z0-9_]+)\}/gi, (_, k) => v[k] ?? "");
/** "For Bais Rochel Paradise, press zero one." with the hall_press words (Abraham's edited words when given). */
export const hallPressText = (hall: string, key: string, words = PROMPTS.hall_press.text) => fill(words, { hall, key });

/** The name's letters a caller can search it by: its first letter, and after a leading "The" the next word's too. */
export function nameStarts(name: string): string[] {
  const words = name.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean);
  const out = words[0] ? [words[0][0]] : [];
  if (words[0] === "the" && words[1] && !out.includes(words[1][0])) out.push(words[1][0]);
  return out;
}
/** The name as searched letter by letter: the whole name, and without a leading "The". */
export const nameForms = (name: string) => {
  const flat = name.toLowerCase().replace(/[^a-z]/g, "");
  const noThe = /^the\s/i.test(name.trim()) ? name.trim().slice(4).toLowerCase().replace(/[^a-z]/g, "") : "";
  return noThe ? [flat, noThe] : [flat];
};

/** One list per starting letter (one to nine halls, alphabetical; over nine the caller types the next letter). */
export function letterLists<T extends HallRow>(halls: T[]): { letter: string; halls: T[] }[] {
  const out: { letter: string; halls: T[] }[] = [];
  for (const l of "abcdefghijklmnopqrstuvwxyz") {
    const list = halls.filter((h) => nameStarts(h.lastName).includes(l));
    if (list.length >= 1 && list.length <= 9) out.push({ letter: l, halls: list });
  }
  return out;
}
/** The starting letter whose list is exactly these halls, in this order (null when none is). */
export function letterOf(halls: HallRow[], all: HallRow[]): string | null {
  const ids = halls.map((h) => h.id).join(",");
  return letterLists(all).find((l) => l.halls.map((h) => h.id).join(",") === ids)?.letter ?? null;
}

/** The words of a letter list ("For The Palm Hall, press one."). */
export const shortListText = (halls: HallRow[], words?: string) => halls.map((h, i) => hallPressText(h.lastName, listKeyWords(i, false), words)).join(" ");
/** The words of the full list ("For Apiryon Hall, press zero one. ..."). */
export const fullListText = (halls: HallRow[], words?: string) => halls.map((h, i) => hallPressText(h.lastName, listKeyWords(i, true), words)).join(" ");

/** "eighteen Getzil Berger Boulevard, Monroe." (the house number and the street type in words). */
export function hallAddressText(h: { house?: string; street?: string }): string {
  const house = splitHouse(h.house ?? "").house;
  const street = findStreet(h.street ?? "")?.spoken ?? (h.street ?? "").trim();
  return `${[houseWords(house), street].filter(Boolean).join(" ")}, Monroe.`;
}

/** The hall slots for the recording text list. */
export function hallSlots(halls: HallRow[], words?: string): Slot[] {
  const group = "Hall names and lists";
  const out: Slot[] = halls.map((h) => ({ key: `hall:${h.id}`, kind: "item", group, label: `Hall name: ${h.lastName}`, text: h.lastName }));
  if (halls.length) out.push({ key: WHOLE_HALL_LIST, kind: "line", group, label: `Whole list: all ${halls.length} halls, two-digit keys (re-record when a hall is added, removed or renamed)`, text: fullListText(halls, words) });
  for (const l of letterLists(halls)) out.push({ key: hallLetterKey(l.letter), kind: "line", group, label: `Whole list: the halls starting with ${l.letter.toUpperCase()}, one-digit keys (re-record when its halls change)`, text: shortListText(l.halls, words) });
  for (const h of halls) if (h.house || h.street) out.push({ key: hallAddressKey(h.id), kind: "line", group, label: `Hall address: ${h.lastName}`, text: hallAddressText(h) });
  return out;
}

/** The hall slots from the live Directory and settings (Admin pages and the slot status). */
export async function liveHallSlots(): Promise<Slot[]> {
  const { db, schema } = await import("@/lib/db");
  const { getSettings } = await import("@/lib/settings");
  const rows = await db.select({ id: schema.directoryEntries.id, firstName: schema.directoryEntries.firstName, lastName: schema.directoryEntries.lastName, phone: schema.directoryEntries.phone, house: schema.directoryEntries.house, street: schema.directoryEntries.street }).from(schema.directoryEntries);
  return hallSlots(pickHalls(rows, (await getSettings()) as Record<string, unknown>));
}
