import { config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import type { Settings } from "@/lib/settings";

/** Who rings when a caller presses 0 ("Speak to someone"). Edited in /admin/settings. */
export type RouteTarget = { label: string; phone: string; ringSeconds: number };

export const RING_MIN = 5;
export const RING_MAX = 60;

/**
 * Numbers that lead back into the hotline: the hotline itself and the public number that is forwarded to it.
 * Ringing one of these makes the call loop into our own phone menu and end within seconds (Abraham, Nov 9, 2026),
 * so they are never rung.
 */
export function loopNumbers(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set([toE164(env.TWILIO_PHONE_NUMBER || ""), toE164(env.NEXT_PUBLIC_HOTLINE_E164 || config.hotlineE164)].filter((x): x is string => Boolean(x)));
}
export const isLoopNumber = (phone: string, env: Record<string, string | undefined> = process.env) => loopNumbers(env).has(toE164(phone) ?? phone);

/** "•••7585" */
export const last4 = (phone: string) => `•••${phone.replace(/\D/g, "").slice(-4)}`;

/** Parse "Label | phone | seconds" lines. Bad lines are reported, not silently dropped. */
export function parseTargets(text: string): { targets: RouteTarget[]; errors: string[] } {
  const targets: RouteTarget[] = [];
  const errors: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split("|").map((x) => x.trim());
    const [label, phoneRaw, secRaw] = parts.length === 1 ? ["", parts[0], ""] : parts;
    const phone = toE164(phoneRaw);
    if (!phone) {
      errors.push(`Not a US or Canada phone number: "${line}"`);
      continue;
    }
    const sec = secRaw ? Number(secRaw) : 20;
    if (!Number.isInteger(sec) || sec < RING_MIN || sec > RING_MAX) {
      errors.push(`Ring time must be ${RING_MIN} to ${RING_MAX} seconds: "${line}"`);
      continue;
    }
    if (isLoopNumber(phone)) {
      errors.push(`${last4(phone)} forwards back to the hotline, so it can't ring a person. Use a staff member's own mobile number: "${line}"`);
      continue;
    }
    targets.push({ label: label || phone, phone, ringSeconds: sec });
  }
  return { targets, errors };
}

/** The numbers to ring, in order. Falls back to the single forwarding number used before routing existed. */
export function routeTargets(s: Pick<Settings, "operatorTargets">): RouteTarget[] {
  const { targets } = parseTargets(s.operatorTargets || "");
  if (targets.length) return targets;
  const fallback = toE164(config.forwardPhone());
  return fallback && !isLoopNumber(fallback) ? [{ label: "Office", phone: fallback, ringSeconds: 25 }] : [];
}

/** One-line summary for the settings page, e.g. "Rings Abraham (20s) → Office (15s) → voicemail". */
export function routeSummary(targets: RouteTarget[], mode: string) {
  if (!targets.length) return "No one to ring: callers go straight to voicemail.";
  const names = targets.map((t) => `${t.label} ${last4(t.phone)} (${t.ringSeconds}s)`);
  if (mode === RING_MODE_STAGGERED) return `Rings ${names.join(", then adds ")} (each keeps ringing) → voicemail`;
  return mode === "simultaneous" ? `Rings ${names.join(" + ")} at the same time → voicemail` : `Rings ${names.join(" → ")} → voicemail`;
}

/**
 * A6 (Complete Rental System checklist p.23, "ring delays: ring some phones later"; Abraham's rule Dec 3, 2026: new
 * options are a choice in Admin, today's behavior stays the default). Ring mode "staggered": step 1 rings the first
 * phone, step 2 rings the first two together, and so on, so the phones lower on the list ring later while the earlier
 * ones keep ringing. Each step lasts the longest ring seconds of the phones in it. Only when chosen on Phone settings.
 */
export const RING_MODE_STAGGERED = "staggered";
export const RING_MODES = ["sequential", "simultaneous", RING_MODE_STAGGERED] as const;

/** The phones that ring at step i of a list (step i goes round the list; everyone at once is one step). Pure. */
export function ringStepPhones<T>(mode: string, targets: readonly T[], i: number, cap = true): T[] {
  if (!targets.length) return [];
  const n = targets.length;
  const at = ((i % n) + n) % n;
  if (mode === "simultaneous") return cap ? targets.slice(0, RING_AT_ONCE_MAX) : [...targets];
  if (mode === RING_MODE_STAGGERED) return targets.slice(0, Math.min(RING_AT_ONCE_MAX, at + 1));
  return [targets[at]];
}

/** How many steps one round of a list has: one (everyone at once) or one per phone. */
export const ringStepsPerRound = (mode: string, n: number) => (mode === "simultaneous" ? 1 : n);

/**
 * Lines that ring a live employee. The id is fixed (it names the ring list, voicemail box and alerts in Admin and the
 * database); the number callers press can change (Abraham, Nov 11, 2026 menu): customer service (id 4) is main-menu
 * key 3; schools and corporate bookings (id 8) is key 9 inside the bookings menu (extension 19); 0 is the operator.
 */
export const RING_KEYS = ["2", "4", "5", "6", "8", "0"] as const;
export type RingKey = (typeof RING_KEYS)[number];

/** The extension number callers press (and staff hear) for each line, plus key 9's voicemail-only box. */
// Nov 19, 2026 (Hark for Abraham): rental issues is key 4, delivery and pickup is key 5 (each line keeps its ring list)
export const EXTENSION_NUMBER: Record<RingKey | "9", string> = { "2": "2", "4": "3", "5": "4", "6": "5", "8": "", "0": "0", "9": "9" };

/**
 * New plan 9C item 21 (Abraham, Dec 2, 2026): each line's extension number, editable in Phone settings (the number staff
 * hear and alerts show; the key callers press is set on Phone screens). Blank = no number (as line 8 today).
 */
export function extensionNumber(s: Partial<Record<`ringNumber${RingKey | "9"}`, string>> | null | undefined, k: RingKey | "9"): string {
  const v = s?.[`ringNumber${k}`];
  return typeof v === "string" && /^\d{0,4}$/.test(v.trim()) ? v.trim() : EXTENSION_NUMBER[k];
}
/** Item 21: the most numbers a line can ring, and the most at the same time (Twilio rings at most 10 in one call). */
export const RING_TARGETS_MAX = 20;
export const RING_AT_ONCE_MAX = 10;
/** Item 21: the most rounds of the list before voicemail. */
export const RING_ROUNDS_MAX = 10;

export const RING_KEY_LABELS: Record<RingKey, string> = {
  "2": "Extension 2: Equipment instructions and guidance",
  "4": "Extension 3: Customer service",
  "5": "Extension 4: Questions or problems during a rental",
  "6": "Extension 5: Delivery and pickup information",
  "8": "Bookings menu 9: Schools and Corporate Orders (no extension number)",
  "0": "Extension 0: Operator",
};

/** Each line's name as staff hear it (Admin, Phone settings; empty uses these). */
export const RING_KEY_DEFAULT_NAMES: Record<RingKey, string> = {
  "2": "Equipment Instructions and Guidance",
  "4": "Customer Service",
  "5": "Rental Issues",
  "6": "Delivery and Pickup",
  "8": "Schools and Corporate Orders",
  "0": "Operator",
};

/** Key 9 is the general voicemail (feedback and comments greeting; no one rings). */
export const FEEDBACK_KEY_DEFAULT_NAME = "Feedback and Comments";

export function extensionName(s: Partial<Record<`ringName${RingKey | "9"}`, string>>, k: RingKey | "9"): string {
  return (s[`ringName${k}`] || "").replace(/\s+/g, " ").trim() || (k === "9" ? FEEDBACK_KEY_DEFAULT_NAME : RING_KEY_DEFAULT_NAMES[k]);
}

/** "Extension 3, Customer Service": how a line or box is shown in alerts (the name always fresh from Admin). */
export const extensionLabel = (s: Partial<Record<`ringName${RingKey | "9"}` | `ringNumber${RingKey | "9"}`, string>>, k: RingKey | "9") =>
  extensionNumber(s, k) ? `Extension ${extensionNumber(s, k)}, ${extensionName(s, k)}` : extensionName(s, k); // schools and corporate: no number

/** Item 21: a line's heading in Admin with its current number and name ("Extension 3: Customer Service"). */
export function lineLabel(s: Partial<Record<`ringName${RingKey | "9"}` | `ringNumber${RingKey | "9"}`, string>>, k: RingKey): string {
  const num = extensionNumber(s, k);
  if (num) return `Extension ${num}: ${extensionName(s, k)}`;
  return k === "8" ? `Bookings menu 9: ${extensionName(s, k)} (no extension number)` : `${extensionName(s, k)} (no extension number)`;
}

/** Item 21: extensions the Owner added ("number | name", one per line). They need Claude to connect them to a key. */
export function parseExtraLines(text: unknown): { lines: { number: string; name: string }[]; problem: string | null } {
  const lines: { number: string; name: string }[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    const [num, ...rest] = l.split("|").map((x) => x.trim());
    const name = rest.join(" ").trim();
    if (!/^\d{1,4}$/.test(num) || !name || name.length > 60) return { lines, problem: `"${l}": write it as number | name, for example 6 | Party Planning.` };
    if (lines.some((x) => x.number === num)) return { lines, problem: `Extension ${num} is listed twice.` };
    lines.push({ number: num, name });
  }
  return { lines, problem: null };
}

/**
 * What a staff member hears when they answer a forwarded call (Abraham, approved word for word; the extension number
 * and name come from Admin): "Call from Hup Up Attractions, extension 3, Customer Service. Press 1 to accept, or
 * press 2 to reject."
 */
/** PH-25 (d): does this line use the hold music (when it is on)? "all" (today) or a list of line keys. */
export function holdMusicLine(s: Record<string, unknown>, k: RingKey): boolean {
  const t = String(s.staffHoldMusicLines ?? "all").trim().toLowerCase();
  if (!t || t === "all") return true;
  return t.split(/[\s,]+/).includes(k);
}

export function staffAnnouncement(
  k: RingKey,
  name: string,
  custom?: string | null,
  // The wording from Hotline prompts (staff_whisper / staff_whisper_no_number), so it can be edited in Admin
  templates: { withNumber: string; noNumber: string } = {
    withNumber: "Call from Hup Up Attractions, extension {number}, {name}. Press 1 to accept, or press 2 to reject.",
    noNumber: "Call from Hup Up Attractions, {name} extension. Press 1 to accept, or press 2 to reject.",
  },
  // item 21: the line's extension number from Phone settings (default: today's)
  number: string = EXTENSION_NUMBER[k],
): string {
  if (custom?.trim()) return custom.trim(); // this extension's own announcement (Phone settings)
  const t = number ? templates.withNumber : templates.noNumber;
  return t.replace(/\{number\}/g, number).replace(/\{name\}/g, name);
}

type RingSettings = Pick<Settings, "operatorTargets" | "operatorMode" | "operatorAcceptPrompt"> &
  Partial<Record<`ringTargets${"2" | "4" | "5" | "6" | "8"}`, string>> &
  Partial<Record<`ringMode${"2" | "4" | "5" | "6" | "8"}`, string>> &
  Partial<Record<`ringAccept${"2" | "4" | "5" | "6" | "8"}`, boolean>> &
  Partial<Record<`ringOn${RingKey}` | `ringShowHotline${RingKey}`, boolean>> &
  Partial<Record<`ringFallback${RingKey}`, string>> &
  Partial<Record<"mainKey8Action" | "staffDndPhones", string>>;

/**
 * New plan (Rental spec 10.2, checklist #9, Dec 3, 2026): Do Not Disturb. The staff phones on Admin "staffDndPhones"
 * (empty = today) are never rung; a list left with no phone sends the caller on as an empty list does (voicemail).
 */
export function dndPhones(s: { staffDndPhones?: unknown }): Set<string> {
  return new Set(String(s.staffDndPhones ?? "").split(/[\n,]+/).map((x) => toE164(x.trim())).filter((x): x is string => Boolean(x)));
}

/** The list a key rings. An empty list for 2, 4, 5, 6 or 8 falls back to the operator list (0). */
export function ringListFor(s: RingSettings, key: RingKey, first?: string | null): { targets: RouteTarget[]; mode: string; accept: boolean; usesOperatorList: boolean; showHotline: boolean } {
  const base = ringListBase(s, key);
  const dnd = dndPhones(s);
  const list = dnd.size ? { ...base, targets: base.targets.filter((t) => !dnd.has(toE164(t.phone) ?? t.phone)) } : base;
  // New plan F9/F10 (RS #2, #3): the known caller's assigned staff member or event-day driver (found once per call,
  // off by default) rings first on a one-after-another line, or with everyone on an everyone-at-once line. A line that
  // rings no one (switched off, closed to voicemail) stays so; a phone on Do Not Disturb is never added.
  const f = first ? toE164(first) : null;
  if (!f || !list.targets.length || dnd.has(f)) return list;
  const rest = list.targets.filter((t) => (toE164(t.phone) ?? t.phone) !== f);
  const own = list.targets.find((t) => (toE164(t.phone) ?? t.phone) === f);
  const secs = Math.min(RING_MAX, Math.max(RING_MIN, Number((s as Record<string, unknown>).assignedRingSeconds ?? 20) || 20));
  return { ...list, targets: [{ label: own?.label ?? "Assigned", phone: f, ringSeconds: own?.ringSeconds ?? secs }, ...rest] };
}
function ringListBase(s: RingSettings, key: RingKey): { targets: RouteTarget[]; mode: string; accept: boolean; usesOperatorList: boolean; showHotline: boolean } {
  // New plan 9C item 21 (Abraham, Dec 2, 2026), Phone settings, each default today's: a line switched off rings no one
  // (callers go to its voicemail); an empty list rings the operator list, or (fallback "voicemail") no one; staff phones
  // show the caller's number, or the hotline number
  const showHotline = s[`ringShowHotline${key}`] === true;
  if (s[`ringOn${key}`] === false) return { targets: [], mode: "sequential", accept: true, usesOperatorList: false, showHotline };
  if (key !== "0") {
    const own = parseTargets(s[`ringTargets${key}`] || "").targets;
    if (own.length) return { targets: own, mode: s[`ringMode${key}`] || "sequential", accept: s[`ringAccept${key}`] !== false, usesOperatorList: false, showHotline };
    if (s[`ringFallback${key}`] === "voicemail") return { targets: [], mode: "sequential", accept: true, usesOperatorList: false, showHotline };
  }
  // PH-01 (d), Admin "mainKey8Action" = "operator" (default "catalog", today): main menu key 0 also rings the schools
  // line's own phones (line 8), after the operator's, each phone once
  if (key === "0" && s.mainKey8Action === "operator") {
    const ops = routeTargets(s);
    const seen = new Set(ops.map((t) => t.phone));
    const extra = parseTargets(s.ringTargets8 || "").targets.filter((t) => !seen.has(t.phone));
    return { targets: [...ops, ...extra], mode: s.operatorMode, accept: s.operatorAcceptPrompt, usesOperatorList: false, showHotline };
  }
  return { targets: routeTargets(s), mode: s.operatorMode, accept: s.operatorAcceptPrompt, usesOperatorList: key !== "0", showHotline };
}

/* ---------------- When a line rings (Abraham, Phone Menu v3) ---------------- */

/** How many times the list rings before voicemail (each ring = that number's ring seconds). */
export function ringAttempts(s: Partial<Record<`ringAttempts${RingKey}`, string | number>>, k: RingKey): number {
  const n = Number(s[`ringAttempts${k}`] ?? 3);
  return Number.isFinite(n) && n >= 1 && n <= RING_ROUNDS_MAX ? Math.round(n) : 3; // item 21: up to 10 rounds
}

/** Winter (standard time) or summer (daylight saving time) in New York on that moment; same rule as the Hours page. */
function seasonAt(at: Date): "winter" | "summer" {
  const offset = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "longOffset" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value ?? "";
    const r = /GMT([+-])(\d{2}):?(\d{2})?/.exec(p);
    return r ? (r[1] === "-" ? -1 : 1) * (Number(r[2]) * 60 + Number(r[3] ?? 0)) : 0;
  };
  return offset(at) > offset(new Date(Date.UTC(at.getUTCFullYear(), 0, 1))) ? "summer" : "winter";
}

/** Minutes since local midnight in New York. */
function nyMinutes(at: Date) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).split(":").map(Number);
  return h * 60 + m;
}

/**
 * After-hours ringing window per line (Abraham, Nov 14, 2026: every hour editable in Admin > Phone settings). Empty
 * "from"/"to" = the whole time the office is closed. On Friday and Erev Yom Tov (Abraham, Nov 26, 2026) the line stops
 * at whichever comes FIRST: the Friday time for the season (winter 3:00 PM, summer 4:00 PM) or the set minutes before
 * candle lighting (90); never past candle lighting. Empty Friday time = only the candle lighting rule.
 */
export const AFTER_HOURS_DEFAULTS: Record<RingKey, { from: string; to: string; erevTo: string; erevToSummer: string; erevBefore: string }> = {
  "0": { from: "", to: "", erevTo: "", erevToSummer: "", erevBefore: "0" },
  "2": { from: "", to: "", erevTo: "", erevToSummer: "", erevBefore: "0" },
  "4": { from: "", to: "", erevTo: "", erevToSummer: "", erevBefore: "0" },
  "5": { from: "", to: "", erevTo: "", erevToSummer: "", erevBefore: "0" },
  "6": { from: "08:00", to: "22:30", erevTo: "15:00", erevToSummer: "16:00", erevBefore: "90" },
  "8": { from: "", to: "", erevTo: "", erevToSummer: "", erevBefore: "0" },
};
type AfterHoursSettings = Partial<Record<`ringAfterHours${RingKey}`, boolean>> &
  Partial<Record<`ringAfterFrom${RingKey}` | `ringAfterTo${RingKey}` | `ringErevTo${RingKey}` | `ringErevToSummer${RingKey}` | `ringErevBefore${RingKey}`, string>>;

const hhmm = (v: string | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((v ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function afterHoursWindow(k: RingKey, s: AfterHoursSettings) {
  const d = AFTER_HOURS_DEFAULTS[k];
  const pick = (key: string, def: string) => {
    const v = (s as Record<string, string | undefined>)[key];
    return v === undefined ? def : v;
  };
  return {
    from: pick(`ringAfterFrom${k}`, d.from),
    to: pick(`ringAfterTo${k}`, d.to),
    erevTo: pick(`ringErevTo${k}`, d.erevTo),
    erevToSummer: pick(`ringErevToSummer${k}`, d.erevToSummer),
    erevBefore: pick(`ringErevBefore${k}`, d.erevBefore),
  };
}

/**
 * Does this line ring right now? During office hours every line rings. Shabbes and Yom Tov (and from candle lighting
 * on Erev): nothing rings. After hours only lines with the after-hours switch on ring, inside their window (above).
 */
export function lineRingsNow(k: RingKey, at: Date, s: AfterHoursSettings, cal: { officeOpen: boolean; shabbosOrYomTov: boolean; candleLighting: Date | null }): boolean {
  if (cal.shabbosOrYomTov) return false;
  if (cal.candleLighting && at >= cal.candleLighting) return false;
  if (cal.officeOpen) return true;
  if (!s[`ringAfterHours${k}`]) return false;
  const w = afterHoursWindow(k, s);
  const now = nyMinutes(at);
  const from = hhmm(w.from) ?? 0;
  const to = hhmm(w.to) ?? 24 * 60;
  let end = to;
  if (cal.candleLighting) {
    // Abraham, Nov 26, 2026: stop at whichever comes FIRST, the season's Friday time or the minutes before candle
    // lighting; never past candle lighting itself (checked above). No summer time set: the winter one all year.
    const erevTo = seasonAt(at) === "summer" ? (hhmm(w.erevToSummer) ?? hhmm(w.erevTo)) : hhmm(w.erevTo);
    const beforeCandles = nyMinutes(new Date(cal.candleLighting.getTime() - (Number(w.erevBefore) || 0) * 60_000));
    // Deep check Nov 30 21:00 E12: with no Friday time set, the line's own end ("to") still applies (it was dropped, so
    // a line set 08:00-13:00 rang until shortly before candle lighting); a Friday time replaces it, as before
    end = erevTo === null ? Math.min(end, beforeCandles) : Math.min(erevTo, beforeCandles);
  }
  // Hotline A item 24: a window that crosses midnight (8 PM to 2 AM) rings from "from" to midnight and from midnight
  // to "to" (it never rang: no moment is both after 8 PM and before 2 AM)
  // Deep check Dec 2 item 8: on Erev, an overnight window keeps its two parts: the early part (midnight to "to", the
  // night before) as set, and the Friday cut only ends the evening part (before, the cut replaced "to", so 8 PM to 2 AM
  // became 8 PM to 3 PM and rang from midnight through Friday morning)
  if (from > to) return now < to || (now >= from && (!cal.candleLighting || now < end));
  if (from > end) return false; // the Friday cut comes before the window starts: nothing rings that evening
  return now >= from && now < end;
}

/**
 * Parked question for Abraham (Dec 2, 2026): how callers reach an added extension (a main-menu key, or typing its
 * number). Built around it: each added extension can ring the same phones as one of the lines above (setting
 * ringExtraRoutes, JSON {"<extension number>": "<line key>"}); not set = not connected (today). No caller can reach an
 * added extension until the way in is chosen.
 */
export function parseExtraRoutes(raw: unknown): Record<string, RingKey> {
  let v: unknown;
  try {
    v = JSON.parse(String(raw ?? "").trim() || "{}");
  } catch {
    v = {};
  }
  const out: Record<string, RingKey> = {};
  if (v && typeof v === "object" && !Array.isArray(v))
    for (const [n, k] of Object.entries(v as Record<string, unknown>)) if (/^\d{1,4}$/.test(n) && (RING_KEYS as readonly string[]).includes(String(k))) out[n] = String(k) as RingKey;
  return out;
}
/** The line an added extension rings like, or null (not connected, or no longer on the added list). */
export function extraRoute(s: { ringExtraLines?: unknown; ringExtraRoutes?: unknown }, num: string): RingKey | null {
  if (!parseExtraLines(s.ringExtraLines).lines.some((l) => l.number === num)) return null;
  return parseExtraRoutes(s.ringExtraRoutes)[num] ?? null;
}

/**
 * PH-15: added extensions on the main menu (pound) with Reached by "key" or "submenu", at least one added extension,
 * and the pound line approved on Hotline prompts. Otherwise false (today: pound is not a menu choice).
 */
export function extKeyLive(s: Record<string, unknown>, waiting: (key: "ext_main_key" | "ext_enter_number" | "ext_submenu_entry") => boolean): boolean {
  if (s.extReachedBy !== "key" && s.extReachedBy !== "submenu") return false;
  if (String(s.extMainKey ?? "#").trim() !== "#") return false;
  if (!parseExtraLines(s.ringExtraLines).lines.length) return false;
  return !waiting("ext_main_key") && !waiting(s.extReachedBy === "submenu" ? "ext_submenu_entry" : "ext_enter_number");
}
