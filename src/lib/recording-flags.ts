import { getSettings, saveSetting } from "@/lib/settings";
import { PROMPTS, type PromptKey } from "@/lib/ivr/prompts";
import { numberWords } from "@/lib/spoken-words";
import type { FlagChoice } from "@/lib/recording-flag-play";

/*
 * "Needs a new recording" (Abraham, Nov 27, 2026, 1:20 AM). Some recordings speak a value that is also an Admin
 * setting or a price (ocean ball prices, the payment-link hold minutes, hours, same-day delivery ranges). They stay
 * whole recordings. When that value is saved with a new amount, every linked recording slot is flagged, its text gets a
 * draft with the new value (waiting for Abraham), a red banner lists the slots, and the Owner gets one email per save.
 * The old recording keeps playing until a new one is uploaded and "Use this one" is pressed (that clears the flag);
 * changing the value back clears it too.
 */

/** A source is "setting:<key>" or "product:<category>:<size order>" (that item's price). */
export type RecordingLink = { source: string; label: string; slots: string[] };
export type RecordingFlag = {
  slot: string;
  source: string;
  label: string;
  from: string;
  to: string;
  at: string;
  fromRaw?: string;
  /** Abraham, Nov 29, 2026, 3:40 PM: the slot's own name, the words its recording says, the words it should say now */
  slotLabel?: string;
  oldWords?: string | null;
  newWords?: string | null;
  toRaw?: string;
  /** Until the new recording: A = a new computer voice clip of the exact new words (default), B = split recordings */
  choice?: FlagChoice;
  /** Option A's clip (a Google voice recording of the new words, Puck, normal speed), when it could be made */
  clipId?: number | null;
  /** A line whose words changed in the system itself (source "text:changed"): the slots to record now (the line
   * itself, or the pieces that replaced it, e.g. its "<line>#lead" before the shared "Bye for now!") */
  pieces?: string[];
  /** false: listed only (the phone line already plays the new pieces); the old recording is never played by it */
  playable?: boolean;
  /** What the line should say now, as Admin shows it (a changing value as {price}, {minutes}...) (Abraham, 8:10 PM) */
  shouldSay?: string | null;
};

const tenMinuteLines = () => (Object.entries(PROMPTS) as [PromptKey, { text: string }][]).filter(([, d]) => /\bten minutes\b/i.test(d.text)).map(([k]) => k);

/** Abraham's starting list (Nov 27, 2026); the Owner can change it on the Recordings page. */
export function defaultLinks(s: Record<string, unknown> = {}): RecordingLink[] {
  // Deep check Dec 2 items 17 and 18 (Admin "pricesFromCatalogInLines" and "hoursLineFromSchedule", both off = today):
  // the delivery prices and the hours are also linked to the whole key 7 recording and the delivery charges line, so a
  // change in Admin warns on the Recordings page and those lines say the new price or hours until recorded again
  const deliveryKeys = ["deliveryBounceKjCents", "deliveryBounceOutCents", "deliveryLaserKjCents", "deliveryLaserOutCents", "deliveryPaddleKjCents", "deliveryPaddleOutCents", "deliveryExtraBoatCents"];
  // P15 (Dec 3, 2026): with key 7 read from pieces (on), a delivery price change alerts Abraham too
  const prices: RecordingLink[] = s.pricesFromCatalogInLines === true || s.key7DeliveryFromPieces !== false ? deliveryKeys.map((k) => ({ source: `setting:${k}`, label: `Delivery charge (${k.replace(/^delivery|Cents$/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()})`, slots: s.key7DeliveryFromPieces !== false ? ["delivery_charges", "whole_hours", "delivery_charges_live"] : ["delivery_charges", "whole_hours"] })) : [];
  const hoursSlots = s.hoursLineFromSchedule === true ? ["key7_cs_hours", "book_r3c", "whole_hours"] : ["key7_cs_hours", "book_r3c"];
  return [
    { source: "product:Ocean balls:1", label: "Price of 200 ocean balls", slots: ["ocean_200", "ocean_balls", "whole_ocean_200"] },
    { source: "product:Ocean balls:2", label: "Price of 500 ocean balls", slots: ["ocean_500", "ocean_balls"] },
    { source: "product:Ocean balls:3", label: "Price of 700 ocean balls", slots: ["ocean_700", "ocean_balls"] },
    { source: "setting:phoneLinkHoldMinutes", label: "Payment link hold on the phone (minutes)", slots: tenMinuteLines() },
    { source: "setting:hoursSchedules", label: "Customer service hours (Hours page)", slots: hoursSlots }, // HP5: book_r3c speaks them too
    { source: "setting:sameDayHoursClose", label: "Same-day delivery time close by (hours)", slots: ["same_day_notice_open", "same_day_notice_after"] },
    { source: "setting:sameDayHoursFar", label: "Same-day delivery time in the surrounding areas (hours)", slots: ["same_day_notice_open", "same_day_notice_after"] },
    ...prices,
  ];
}

/** The links in use: the Owner's list (Recordings page), or the starting list. */
export function recordingLinks(s: { recordingLinks?: string | null }): RecordingLink[] {
  try {
    const own = JSON.parse(String(s.recordingLinks ?? "")) as RecordingLink[];
    if (Array.isArray(own) && own.length) return own.filter((l) => l && typeof l.source === "string" && Array.isArray(l.slots));
  } catch {
    // not set yet: the starting list
  }
  return defaultLinks(s as Record<string, unknown>);
}

export function recordingFlags(s: { recordingFlags?: string | null }): RecordingFlag[] {
  try {
    const f = JSON.parse(String(s.recordingFlags ?? "[]")) as RecordingFlag[];
    return Array.isArray(f) ? f : [];
  } catch {
    return [];
  }
}

/** The value each slot's whole recording was made with ("<slot>|<source>" -> raw value; Abraham, Nov 30, 10:17 PM ET). */
export function recordingValues(s: { recordingValues?: unknown }): Record<string, string> {
  try {
    const raw = s.recordingValues ?? "{}";
    const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, string>;
    return v && typeof v === "object" && !Array.isArray(v) ? { ...MADE_WITH_DEFAULTS, ...v } : { ...MADE_WITH_DEFAULTS };
  } catch {
    return { ...MADE_WITH_DEFAULTS };
  }
}
/** Values Abraham named for a whole recording (Nov 30, 2026, 10:25 PM ET: pay_link_sent is the whole recording at 10). */
export const MADE_WITH_DEFAULTS: Record<string, string> = { "pay_link_sent|setting:phoneLinkHoldMinutes": "10" };
export const valueKey = (slot: string, source: string) => `${slot}|${source}`;

/** The plain-English flag line for a slot. */
export function flagLine(f: RecordingFlag) {
  return `Needs a new recording: the setting ${f.label} changed from ${f.from} to ${f.to}`;
}

/** How a value is said inside a recording ("10" minutes -> "ten"; 1000 cents -> "$10"). */
function spokenForms(source: string, v: string): string[] {
  if (source.startsWith("product:")) {
    const cents = Number(v);
    const d = cents / 100;
    return Number.isFinite(cents) ? [`$${Number.isInteger(d) ? d : d.toFixed(2)}`] : [];
  }
  const n = Number(v);
  // Deep check Nov 30 (06:15 merge): Admin allows a phone hold up to 240 minutes; 100 and up were never said
  if (Number.isInteger(n) && n > 0 && n < 1000) return [numberWords(n).join(" "), String(n)];
  return [];
}

/** Replaces a spoken value only as a whole word or amount ("ten" never inside "listen", "$10" never inside "$100"). */
export function replaceSpoken(text: string, oldWord: string, newWord: string): string {
  const esc = oldWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(?<![A-Za-z0-9$])${esc}(?![A-Za-z0-9]|[.,]\\d)`, "g"), () => newWord);
}
export function hasSpoken(text: string, word: string) {
  return replaceSpoken(text, word, "\u0000") !== text;
}

/** The value as staff read it in the banner and email. */
function shown(source: string, v: string) {
  if (source.startsWith("product:")) return `$${(Number(v) / 100).toFixed(2)}`;
  return v.length > 60 ? "new hours" : v;
}

/** Eastern time for the audit log ("Sun, Nov 29, 2026, 3:40 PM ET"). */
const eastern = (d = new Date()) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

/** Every alert, choice and clear in the audit log (who, when Eastern; Abraham, Nov 29, 2026, 3:40 PM, point 5). */
async function auditFlag(action: "recording.alert" | "recording.alert_choice" | "recording.alert_cleared", slot: string, after: Record<string, unknown>, userId: number | null) {
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId, action, entityType: "recording_slot", entityId: slot, after: { ...after, at: eastern() } }).catch((e) => console.error("[recording flags audit]", (e as Error).message));
}

/** The slot's name and the words it says now (its live text for a phone line; a word or custom slot's own text). */
async function slotNow(slot: string): Promise<{ label: string; words: string | null }> {
  if (slot in PROMPTS) {
    const { liveText } = await import("@/lib/prompt-versions");
    return { label: (PROMPTS as Record<string, { label: string }>)[slot].label, words: await liveText(slot as PromptKey) };
  }
  const { findSlot } = await import("@/lib/slot-status");
  const s = await findSlot(slot).catch(() => null);
  return { label: s?.label ?? slot, words: s?.text ?? null };
}

/** The recorded words with the new value in place of the one the recording says; null when it can't be found. */
/**
 * PH-23 (Dec 2, 2026): the delivery charges line's words with the delivery prices from Admin (the approved words of
 * Nov 27, 2026, with each amount in its own place). A plain replace of "$10" would also change another line's $10.
 */
const DELIVERY_KEYS = ["deliveryBounceKjCents", "deliveryBounceOutCents", "deliveryLaserKjCents", "deliveryLaserOutCents", "deliveryPaddleKjCents", "deliveryPaddleOutCents", "deliveryExtraBoatCents"] as const;
const DELIVERY_DEFAULTS: Record<(typeof DELIVERY_KEYS)[number], string> = { deliveryBounceKjCents: "1000", deliveryBounceOutCents: "1500", deliveryLaserKjCents: "1500", deliveryLaserOutCents: "2000", deliveryPaddleKjCents: "1000", deliveryPaddleOutCents: "1500", deliveryExtraBoatCents: "500" };
export function deliveryChargesWords(s: Record<string, unknown>): string {
  const d = (k: (typeof DELIVERY_KEYS)[number]) => {
    const c = Number(s[k] ?? DELIVERY_DEFAULTS[k]);
    const n = Number.isFinite(c) ? c : Number(DELIVERY_DEFAULTS[k]);
    return "$" + (n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2));
  };
  return "Delivery charges, one charge per order: Bounce houses: " + d("deliveryBounceKjCents") + " in Kiryas Joel, " + d("deliveryBounceOutCents") + " outside Kiryas Joel. Laser tag: " + d("deliveryLaserKjCents") + " in Kiryas Joel, " + d("deliveryLaserOutCents") + " outside Kiryas Joel. Paddle boats: " + d("deliveryPaddleKjCents") + " in Kiryas Joel, " + d("deliveryPaddleOutCents") + " outside, plus " + d("deliveryExtraBoatCents") + " for each extra boat. Ocean balls: free delivery. Orders with laser tag pay the laser tag price.";
}
/** The new words of a line that says the delivery prices: that part rebuilt with the new price (null when not found). */
function deliveryWordsWithValue(recorded: string | null | undefined, s: Record<string, unknown>, key: string, fromRaw: string, to: string): string | null {
  if (!recorded) return null;
  const before = deliveryChargesWords({ ...s, [key]: fromRaw });
  if (!recorded.includes(before)) return null;
  const next = recorded.replace(before, deliveryChargesWords({ ...s, [key]: to }));
  return next === recorded ? null : next;
}

export function wordsWithValue(recorded: string | null | undefined, source: string, fromRaw: string, to: string): string | null {
  if (!recorded) return null;
  const [oldWord] = spokenForms(source, fromRaw).filter((w) => hasSpoken(recorded, w));
  const [newWord] = spokenForms(source, to);
  if (!oldWord || !newWord) return null;
  const next = replaceSpoken(recorded, oldWord, newWord);
  return next === recorded ? null : next;
}

/**
 * Option A's clip: a Google voice recording of the exact new words in the hotline voice (Puck, normal speed), made once
 * per wording and reused (a few dozen characters, inside Google's free monthly allowance). Null when it can't be made
 * (no Google voice key, or Google did not answer): Puck then says the new words live.
 */
async function clipFor(slot: string, words: string, userId: number | null): Promise<number | null> {
  if (!(slot in PROMPTS)) return null;
  try {
    const { makeGoogleRecording } = await import("@/lib/prompt-recordings");
    return (await makeGoogleRecording(slot, words, userId))?.id ?? null;
  } catch (e) {
    console.error("[recording flags] new computer voice clip", slot, (e as Error).message);
    return null;
  }
}

/**
 * A linked value was saved. Flags (or, when it is back to its old value, unflags) every linked slot, makes a draft of
 * the slot text with the new value when the old one is found in it, and emails the Owner once. Never throws.
 */
export async function linkedValueChanged(source: string, before: unknown, after: unknown, userId: number | null = null) {
  try {
    const from = String(before ?? "");
    const to = String(after ?? "");
    if (from === to) return;
    const s = (await getSettings()) as Record<string, unknown>;
    const links = recordingLinks(s as never).filter((l) => l.source === source);
    if (!links.length) return;
    const isDelivery = (DELIVERY_KEYS as readonly string[]).includes(source.replace(/^setting:/, "")); // PH-23
    let flags = recordingFlags(s as never);
    const made = recordingValues(s as never);
    const madeBefore = JSON.stringify(made);
    const now = new Date().toISOString();
    const touched: RecordingFlag[] = [];
    for (const link of links) {
      for (const slot of link.slots) {
        const old = flags.find((f) => f.slot === slot && f.source === source);
        // Abraham, Nov 30, 2026, 10:17 PM ET: the value the whole recording was made with (stored per slot; the first
        // time, the value before this change, which is the one the recording says)
        const k = valueKey(slot, source);
        const baseline = made[k] ?? old?.fromRaw ?? from;
        made[k] = baseline;
        if (to === baseline || (!old?.fromRaw && old && old.from === shown(source, to))) {
          // the setting equals the value the recording says: the whole recording plays, no alert
          if (old) {
            flags = flags.filter((f) => f !== old);
            await auditFlag("recording.alert_cleared", slot, { why: "The setting was changed back: the recording says the right words again", source, label: link.label }, userId);
          }
          await draftWithNewValue(slot, source, from, to, userId); // its automatic draft is set aside
          continue;
        }
        if (old) {
          old.to = shown(source, to);
          old.toRaw = to;
          old.at = now;
          old.newWords = isDelivery ? deliveryWordsWithValue(old.oldWords, s, source.slice(8), old.fromRaw ?? baseline, to) : wordsWithValue(old.oldWords, source, old.fromRaw ?? baseline, to);
          touched.push(old);
        } else {
          const here = await slotNow(slot);
          const f: RecordingFlag = { slot, source, label: link.label, from: shown(source, baseline), to: shown(source, to), at: now, fromRaw: baseline, toRaw: to, slotLabel: here.label, oldWords: here.words, newWords: isDelivery ? deliveryWordsWithValue(here.words, s, source.slice(8), baseline, to) : wordsWithValue(here.words, source, baseline, to), choice: "A", clipId: null };
          flags.push(f);
          touched.push(f);
        }
        await draftWithNewValue(slot, source, from, to, userId);
      }
    }
    if (JSON.stringify(made) !== madeBefore) await saveSetting("recordingValues" as never, JSON.stringify(made) as never, userId, "The value each recording was made with (automatic)");
    // Option A (the default): the new words' computer voice clip, made now so the next call plays it
    for (const f of touched) {
      f.clipId = (f.choice ?? "A") === "A" && f.newWords ? await clipFor(f.slot, f.newWords, userId) : (f.clipId ?? null);
      await auditFlag("recording.alert", f.slot, { slotLabel: f.slotLabel, oldWords: f.oldWords, newWords: f.newWords, source, label: f.label, from: f.from, to: f.to, choice: f.choice ?? "A", clipMade: Boolean(f.clipId) }, userId);
    }
    await saveSetting("recordingFlags" as never, JSON.stringify(flags) as never, userId, "Needs a new recording (automatic)");
    // decided item A11: the email is the default; the alternative (email Off: the Owner's banner only) is a switch
    if (touched.length && recordingAlertEmailOn(s)) await emailOwner(touched);
  } catch (e) {
    console.error("[recording flags]", source, e);
  }
}

/**
 * A draft of the slot's text with the new value, waiting for Abraham (only when the old value is in the text). It
 * starts from the open draft (another linked value may have changed in the same line, e.g. the ocean ball prices),
 * else from the wording live now (the Owner's own edits stay), never from the original wording in the code. When the
 * value goes back and the draft becomes the live wording again, the draft is set aside.
 */
async function draftWithNewValue(slot: string, source: string, from: string, to: string, userId: number | null) {
  if (!(slot in PROMPTS)) return;
  const { liveText, saveDraft, discardDraft } = await import("@/lib/prompt-versions");
  const { db, schema } = await import("@/lib/db");
  const { and, desc, eq } = await import("drizzle-orm");
  const [open] = await db
    .select()
    .from(schema.promptVersions)
    .where(and(eq(schema.promptVersions.promptKey, slot), eq(schema.promptVersions.status, "draft")))
    .orderBy(desc(schema.promptVersions.id))
    .limit(1);
  const live = await liveText(slot as PromptKey);
  const base = open?.text ?? live;
  const [oldWord] = spokenForms(source, from).filter((w) => hasSpoken(base, w));
  const [newWord] = spokenForms(source, to);
  if (!oldWord || !newWord) return;
  const next = replaceSpoken(base, oldWord, newWord);
  if (next === base) return;
  if (next.trim() === live.trim()) {
    if (open) await discardDraft(open.id, userId).catch(() => undefined);
    return;
  }
  await saveDraft(slot, next, userId).catch(() => undefined);
}

/** A new recording was put on the line ("Use this one"): its flag is cleared. */
export async function clearRecordingFlag(slot: string, userId: number | null = null, recordedAt: Date | null = null) {
  const s = (await getSettings()) as Record<string, unknown>;
  const flags = recordingFlags(s as never);
  // Extra check HP6 (Nov 27, 2026): a recording made before the value changed still says the old value, so choosing it
  // keeps the flag; only a recording made after the change clears it (no date given: cleared, as before)
  // a piece of a words-changed line: that piece is done; the line leaves the list when every piece is
  for (const f of flags) if (f.source === TEXT_CHANGED && f.slot !== slot && f.pieces?.includes(slot) && (recordedAt === null || Date.parse(f.at) <= recordedAt.getTime())) f.pieces = f.pieces.filter((p) => p !== slot);
  const left = flags.filter((f) => !(f.source === TEXT_CHANGED && f.pieces && f.pieces.length === 0) && (f.slot !== slot || (recordedAt !== null && Date.parse(f.at) > recordedAt.getTime())));
  if (JSON.stringify(left) !== JSON.stringify(recordingFlags(s as never))) {
    // the new recording says the value set now: that is the value it was made with from now on
    const made = recordingValues(s as never);
    let madeChanged = false;
    for (const f of flags) if (!left.includes(f) && f.source !== TEXT_CHANGED && f.toRaw !== undefined) { made[valueKey(f.slot, f.source)] = f.toRaw; madeChanged = true; }
    if (madeChanged) await saveSetting("recordingValues" as never, JSON.stringify(made) as never, userId, "New recording put on the line: the value it was made with");
    await saveSetting("recordingFlags" as never, JSON.stringify(left) as never, userId, "New recording put on the line");
    const gone = new Set(flags.filter((f) => !left.includes(f)).map((f) => f.slot));
    for (const g of gone.size ? gone : new Set([slot])) await auditFlag("recording.alert_cleared", g, { why: g === slot ? "A new recording was put on the line" : `Its last new piece (${slot}) was put on the line` }, userId);
  }
}

/** Is this slot flagged with an alert that a recording made at `recordedAt` would clear? */
export async function flaggedBefore(slot: string, recordedAt: Date): Promise<boolean> {
  const flags = recordingFlags((await getSettings()) as never);
  return flags.some((f) => (f.slot === slot || f.pieces?.includes(slot)) && Date.parse(f.at) <= recordedAt.getTime());
}

export const TEXT_CHANGED = "text:changed";
/** The line's words now, with its changing values as {price}, {minutes}... (what it should say) */
async function lineWords(key: string): Promise<string | null> {
  if (!(key in PROMPTS)) return null;
  const { liveText } = await import("@/lib/prompt-versions");
  return liveText(key as PromptKey);
}
const plain = (t: string | null | undefined) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Lines whose words changed in the system itself, not by an Admin setting (main phone session, Nov 29, 2026: the
 * shared "Bye for now!", the new goodbye words, the add-on lines that now say the real price). A recording on the line
 * says the words it was made for (saved with each upload from now on; for an older upload, the text Abraham confirmed
 * before it was recorded). When those words are not the line's words now (punctuation and capitals aside), the line is
 * listed in the same "We need to change the following recording(s):" alert: the line itself, or the pieces that took
 * its place (its "<line>#lead" before the shared "Bye for now!", the fixed parts around a price). It leaves the list by
 * itself once the new recordings are on the line. Every open and clear is logged. Returns how many are listed.
 */
export async function syncTextFlags(userId: number | null = null): Promise<number> {
  const { db, schema } = await import("@/lib/db");
  const { currentSlots } = await import("@/lib/slot-status");
  const { recordingKeysFor } = await import("@/lib/prompt-recordings");
  const { BYE_FULL_RECORDINGS } = await import("@/lib/ivr/prompts");
  const live = (await db.select({ key: schema.voicePrompts.key, rec: schema.voicePrompts.recordingId }).from(schema.voicePrompts)).filter((r) => r.rec);
  const recs = new Map((await db.select({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey, complete: schema.promptRecordings.complete, source: schema.promptRecordings.source, wording: schema.promptRecordings.wording, at: schema.promptRecordings.createdAt }).from(schema.promptRecordings)).map((r) => [r.id, r]));
  const confirmed = new Map((await db.select().from(schema.recordingSlots)).map((r) => [r.key, r]));
  const slots = await currentSlots();
  const byKey = new Map(slots.map((x) => [x.key, x]));
  const onLine = new Set(live.filter((r) => { const x = recs.get(r.rec!); return x && x.complete && x.source === "upload"; }).map((r) => r.key));
  const found: RecordingFlag[] = [];
  const now = new Date().toISOString();
  for (const r of live) {
    const rec = recs.get(r.rec!);
    if (!rec || !rec.complete || rec.source !== "upload" || !recordingKeysFor(r.key).includes(rec.key)) continue;
    const c = confirmed.get(r.key);
    const said = rec.wording ?? (c?.confirmedText && c.confirmedAt && c.confirmedAt.getTime() <= rec.at.getTime() ? c.confirmedText : null);
    if (!said) continue; // the words it says are not known: not guessed
    // a price line's whole recording plays while the price is the one it says (Abraham, Nov 30, 2026, 10:17 PM ET): no
    // alert for its new words; a different price is listed by the price link (linkedValueChanged)
    if ((PROMPTS as Record<string, { vars?: string[] }>)[r.key]?.vars?.includes("price") && /\$\d/.test(said)) continue;
    const here = byKey.get(r.key);
    // a line ending with "Bye for now!" plays its own words from "<line>#lead" and then the shared "Bye for now!"
    // (main phone session, Nov 29, 2026): its whole-line recording no longer plays, so its lead is to record
    const leadKey = `${r.key}#lead`;
    const lead = byKey.get(leadKey); // listed only for a line that ends with "Bye for now!"
    if (lead && !BYE_FULL_RECORDINGS.includes(r.key)) {
      if (onLine.has(leadKey)) continue;
      const label = (PROMPTS as Record<string, { label: string }>)[r.key]?.label ?? r.key;
      found.push({ slot: r.key, source: TEXT_CHANGED, label: "the words of this line changed", from: "the recorded words", to: "the words now", at: now, slotLabel: label, oldWords: said, newWords: `${lead.text} (then the shared "Bye for now!")`, shouldSay: await lineWords(r.key), choice: "A", clipId: null, pieces: [leadKey], playable: false });
      continue;
    }
    if (here) {
      if (plain(here.text) === plain(said)) continue;
      found.push({ slot: r.key, source: TEXT_CHANGED, label: "the words of this line changed", from: "the recorded words", to: "the words now", at: now, slotLabel: here.label, oldWords: said, newWords: here.text, choice: "A", clipId: null, pieces: [r.key], playable: true });
      continue;
    }
    // the line is now put together from pieces (its lead before the shared "Bye for now!", the parts around a price)
    const pieces = slots.filter((x) => x.key.startsWith(`${r.key}#`) && !onLine.has(x.key));
    if (!pieces.length) continue; // retired, or every new piece is already recorded
    const label = (PROMPTS as Record<string, { label: string }>)[r.key]?.label ?? r.key;
    found.push({ slot: r.key, source: TEXT_CHANGED, label: "the words of this line changed", from: "the recorded words", to: "the words now", at: now, slotLabel: label, oldWords: said, newWords: await lineWords(r.key), shouldSay: await lineWords(r.key), choice: "A", clipId: null, pieces: pieces.map((x) => x.key), playable: false });
  }
  const all = recordingFlags((await getSettings()) as never);
  const kept = all.filter((f) => f.source !== TEXT_CHANGED);
  const before = new Map(all.filter((f) => f.source === TEXT_CHANGED).map((f) => [f.slot, f]));
  const next = found.map((f) => {
    const old = before.get(f.slot);
    // still the same change: keep when it was listed and the Owner's choice
    return old && old.newWords === f.newWords ? { ...f, at: old.at, choice: old.choice ?? "A", clipId: old.clipId ?? null } : f;
  });
  const changed = JSON.stringify(next) !== JSON.stringify([...before.values()]);
  if (!changed) return next.length;
  for (const f of next) if (!before.has(f.slot) || before.get(f.slot)!.newWords !== f.newWords) await auditFlag("recording.alert", f.slot, { slotLabel: f.slotLabel, oldWords: f.oldWords, newWords: f.newWords, source: TEXT_CHANGED, pieces: f.pieces, choice: f.choice }, userId);
  for (const [slot] of before) if (!next.some((f) => f.slot === slot)) await auditFlag("recording.alert_cleared", slot, { why: "The new recordings are on the line" }, userId);
  await saveSetting("recordingFlags" as never, JSON.stringify([...kept, ...next]) as never, userId, "Recordings whose words changed (automatic)");
  return next.length;
}

let lastTextSync = 0;
/** At most every 10 minutes per server (the Admin pages call it for the Owner). Never throws. */
export async function syncTextFlagsSoon(userId: number | null = null) {
  if (Date.now() - lastTextSync < 10 * 60_000) return;
  lastTextSync = Date.now();
  await syncTextFlags(userId).catch((e) => console.error("[recording flags] words-changed check", (e as Error).message));
}

/**
 * The Owner's choice for a flagged slot (A: new computer voice, B: split recordings). Choosing A makes the clip of the
 * exact new words when it isn't made yet. Logged. Returns false when the slot is not flagged.
 */
export async function setFlagChoice(slot: string, choice: FlagChoice, userId: number | null): Promise<boolean> {
  if (choice !== "A" && choice !== "B") return false;
  const flags = recordingFlags((await getSettings()) as never);
  const mine = flags.filter((f) => f.slot === slot);
  if (!mine.length) return false;
  for (const f of mine) {
    f.choice = choice;
    if (choice === "A" && f.newWords && !f.clipId) f.clipId = await clipFor(slot, f.newWords, userId);
  }
  await saveSetting("recordingFlags" as never, JSON.stringify(flags) as never, userId, `Recording alert: option ${choice} chosen`);
  await auditFlag("recording.alert_choice", slot, { choice, meaning: choice === "A" ? "New computer voice" : "Split recordings", clipMade: Boolean(mine[0].clipId) }, userId);
  return true;
}

/** Decided item A11 (Nov 29, 2026): the recording alert is emailed to the Owner (On, the default); Off = banner only. */
export const recordingAlertEmailOn = (st: Record<string, unknown>) => st.recordingAlertEmailOn !== false;

async function emailOwner(list: RecordingFlag[]) {
  const { config, LIVE_PUBLIC_EMAIL } = await import("@/lib/config");
  const to = config.adminEmail() || LIVE_PUBLIC_EMAIL;
  const { sendEmail } = await import("@/lib/notify");
  const lines = list.map((f) => `- ${f.slot}: ${flagLine(f)}.`);
  await sendEmail(
    to,
    "Hup Up Attractions: recordings need a new recording",
    [`A setting that is spoken inside some recordings was changed. These recording slots need a new recording:`, "", ...lines, "", "The old recording keeps playing until a new one is uploaded and \"Use this one\" is pressed.", `${config.baseUrl()}/admin/phone/prompts/slots`].join("\n"),
  ).catch((e) => console.error("[recording flags email]", e));
}
