import { todayISO } from "@/lib/dates";
import { fixedFromGregorian } from "@/lib/hup-calendar/hebrew-date";
import { holidaysOn } from "@/lib/hup-calendar/holidays";

/**
 * Recording Studio item 35: scheduled versions. A rule says which recording a slot plays on certain days (Eastern
 * time): a date range, Chanukah, Chol Hamoed, summer (a month-day range every year) or custom days of the week. Only
 * while the Owner's switch studioScheduleOn is on (Off today); off, every slot plays its Use This One recording as now.
 * The recording must be a finished upload made for that slot (the same check the phone line already makes), so a
 * schedule can never play another slot's file. The Shabbos and Yom Tov rules are unchanged: they decide which lines
 * play; a schedule only chooses which recording one line uses.
 */
export type ScheduleRule =
  | { kind: "range"; from: string; to: string }
  | { kind: "chanukah" }
  | { kind: "cholHamoed" }
  | { kind: "summer"; from: string; to: string } // "06-15" to "09-01", every year
  | { kind: "weekdays"; days: number[] }; // 0 = Sunday

export type Schedule = { id: string; slot: string; recordingId: number; rule: ScheduleRule; note?: string };
export const RULE_LABEL: Record<ScheduleRule["kind"], string> = { range: "Date Range", chanukah: "Chanukah", cholHamoed: "Chol Hamoed", summer: "Summer (Every Year)", weekdays: "Days of the Week" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MD = /^\d{2}-\d{2}$/;

export function cleanSchedules(raw: unknown): Schedule[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = raw.trim() ? JSON.parse(raw) : []; } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  return v.slice(0, 500).flatMap((x, i) => {
    const s = (x ?? {}) as Record<string, unknown>;
    const r = (s.rule ?? {}) as Record<string, unknown>;
    const slot = String(s.slot ?? "").trim();
    const recordingId = Number(s.recordingId);
    if (!slot || !Number.isInteger(recordingId) || recordingId <= 0) return [];
    let rule: ScheduleRule | null = null;
    if (r.kind === "range" && ISO.test(String(r.from)) && ISO.test(String(r.to)) && String(r.from) <= String(r.to)) rule = { kind: "range", from: String(r.from), to: String(r.to) };
    else if (r.kind === "chanukah" || r.kind === "cholHamoed") rule = { kind: r.kind };
    else if (r.kind === "summer" && MD.test(String(r.from)) && MD.test(String(r.to))) rule = { kind: "summer", from: String(r.from), to: String(r.to) };
    else if (r.kind === "weekdays" && Array.isArray(r.days)) {
      const days = [...new Set(r.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      if (days.length) rule = { kind: "weekdays", days };
    }
    if (!rule) return [];
    return [{ id: String(s.id ?? `s${i + 1}`).slice(0, 40), slot, recordingId, rule, ...(s.note ? { note: String(s.note).slice(0, 200) } : {}) }];
  });
}

/** Whether a rule covers this New York date (YYYY-MM-DD). */
export function ruleOn(rule: ScheduleRule, iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  if (rule.kind === "range") return iso >= rule.from && iso <= rule.to;
  if (rule.kind === "summer") {
    const md = iso.slice(5);
    return rule.from <= rule.to ? md >= rule.from && md <= rule.to : md >= rule.from || md <= rule.to;
  }
  if (rule.kind === "weekdays") return rule.days.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  const hol = holidaysOn(fixedFromGregorian(y, m, d));
  // the eight days of Chanukah (25 Kislev on); the evening of the first candle is not yet Chanukah day
  if (rule.kind === "chanukah") return hol.some((h) => h.key.startsWith("Chanukah") && !h.flags.includes("EREV"));
  return hol.some((h) => h.flags.includes("CHOL_HAMOED"));
}

/** The recording each scheduled slot plays now (the first rule in the list wins for a slot). */
export function scheduledNow(schedules: Schedule[], now = new Date()): Map<string, number> {
  const iso = todayISO(now);
  const out = new Map<string, number>();
  for (const s of schedules) if (!out.has(s.slot) && ruleOn(s.rule, iso)) out.set(s.slot, s.recordingId);
  return out;
}

/** The calendar view: for each day from `fromIso`, which slots play a scheduled recording. */
export function scheduleCalendar(schedules: Schedule[], fromIso: string, days = 42): { date: string; plays: { slot: string; recordingId: number; rule: string }[] }[] {
  const [y, m, d] = fromIso.split("-").map(Number);
  const out: { date: string; plays: { slot: string; recordingId: number; rule: string }[] }[] = [];
  for (let i = 0; i < Math.min(400, days); i++) {
    const iso = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
    const seen = new Set<string>();
    const plays = schedules.filter((s) => { if (seen.has(s.slot) || !ruleOn(s.rule, iso)) return false; seen.add(s.slot); return true; }).map((s) => ({ slot: s.slot, recordingId: s.recordingId, rule: RULE_LABEL[s.rule.kind] }));
    out.push({ date: iso, plays });
  }
  return out;
}

/** For the phone line: the voice_prompts rows with today's scheduled recordings in place (switch on only). */
export function applySchedule<T extends { key: string; recordingId: number | null }>(rows: T[], settings: Record<string, unknown>, now = new Date(), blank?: (key: string) => T): T[] {
  if (settings.studioScheduleOn !== true) return rows;
  const now1 = scheduledNow(cleanSchedules(settings.studioSchedules), now);
  if (!now1.size) return rows;
  const out = rows.map((r) => (now1.has(r.key) ? { ...r, recordingId: now1.get(r.key)! } : r));
  if (blank) for (const [k, id] of now1) if (!rows.some((r) => r.key === k)) out.push({ ...blank(k), recordingId: id });
  return out;
}
