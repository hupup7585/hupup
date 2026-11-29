import { db, schema } from "@/lib/db";
import { PIECE_ALIAS, PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";
import { BALLOON_MENU, balloonEntry } from "@/lib/ivr/balloon-menu";
import { recordingKeysFor } from "@/lib/prompt-recordings";
import { slotsWithStatus } from "@/lib/slot-status";

/**
 * "Still the computer voice on a booking call" (board item 15, Abraham's 8:41 PM test call, check 1): every recording
 * piece the main booking path needs that has no recording on the line, so it is said in the computer voice:
 *  - the box 154 pieces, and each active balloon's list clips (name, item number, key)
 *  - the rental name clips of every active item (one, and two or more)
 *  - the number clips live prices and dates use (number words, one-piece 21 to 99, hundred, dollars, cents, the
 *    dates: ordinals, weekdays, months)
 *  - the box 18 pieces ("To book the ...", "To add it also for ...", "for only ... more")
 *  - the "Successfully added to your cart" pieces
 *  - the laser tag and paddle boat list lines
 * "On the line" uses the phone's own rule (loadPromptOverrides in src/lib/ivr/prompts.ts): a finished upload made for
 * that slot (or its earlier line) and put on the line with "Use this one"; a piece shared with another line
 * (PIECE_ALIAS) counts when that line has one. One-piece numbers are their own slots (never glued).
 */
const NUMBER_GROUPS = new Set(["Number clips (live numbers, item digits, prices)", "Number words 21 to 99", "Dates and times"]);
const LIST_LINE = /^(laser_open|paddle_open|laser_item_\d+|paddle_item_\d+|second_paddle|second_laser)$/;
const PIECE = /^(box154|box18_book|box18_second|box25_added)#\d+$/;

/** The slot keys the booking path uses, given the active catalog items' names. */
export function bookingPathNeeds(key: string, group: string, activeNames: string[]): boolean {
  if (PIECE.test(key) || key.startsWith("item:") || NUMBER_GROUPS.has(group)) return true;
  if (LIST_LINE.test(key)) return key in PROMPTS && !RETIRED_PROMPTS.has(key);
  const b = /^balloon_(name|num|key)_(.+)$/.exec(key);
  if (b) {
    const entry = BALLOON_MENU.find((x) => (b[1] === "key" ? x.key === b[2] : x.number === b[2]));
    return Boolean(entry && activeNames.some((n) => balloonEntry(n)?.key === entry.key));
  }
  return false;
}

/** The slot keys with a recording on the line, by the phone's rule. */
export async function keysOnTheLine(): Promise<Set<string>> {
  const rows = await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts);
  const recs = new Map((await db.select({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey, complete: schema.promptRecordings.complete, source: schema.promptRecordings.source }).from(schema.promptRecordings)).map((r) => [r.id, r]));
  const on = new Set<string>();
  for (const r of rows) {
    const rec = r.rec ? recs.get(r.rec) : undefined;
    if (rec && rec.complete && rec.source === "upload" && recordingKeysFor(r.key).includes(rec.key)) on.add(r.key);
  }
  return on;
}

export type ComputerVoicePiece = { key: string; label: string; group: string; text: string };

export async function computerVoiceList(): Promise<ComputerVoicePiece[]> {
  const active = (await db.select({ name: schema.products.name, active: schema.products.active }).from(schema.products)).filter((p) => p.active).map((p) => p.name);
  const on = await keysOnTheLine();
  const slots = await slotsWithStatus();
  return slots
    .filter((s) => bookingPathNeeds(s.key, s.group, active))
    .filter((s) => !on.has(PIECE_ALIAS[s.key] ?? s.key) && !on.has(s.key))
    .map((s) => ({ key: s.key, label: s.label, group: s.group, text: s.text }));
}
