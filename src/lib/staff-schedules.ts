/**
 * Staff schedules (deep check A-31, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default (staffSchedulesOn).
 * staffSchedules: one line per person, "Name: Sun, Mon, Tue | off 2026-12-10, 2026-12-11" (working days, then days off;
 * no days = every day). Someone with no line counts as working (as today).
 * - Assigning a stop to someone off that day still saves, with a note (a warning, not a block).
 * - Deliveries shows "Off This Day" beside such a driver; the Calendar shows who works each day.
 */
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export type Schedule = { name: string; days: number[] | null; off: string[] };

export function parseSchedules(raw: unknown): Schedule[] {
  return String(raw ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes(":"))
    .map((l) => {
      const i = l.indexOf(":");
      const name = l.slice(0, i).trim();
      const [daysPart, offPart = ""] = l.slice(i + 1).split("|");
      const days = daysPart
        .split(",")
        .map((d) => DAYS.indexOf(d.trim().slice(0, 3).toLowerCase()))
        .filter((d) => d >= 0);
      const off = (offPart.replace(/^\s*off\s*/i, "").match(/\d{4}-\d{2}-\d{2}/g) ?? []).slice(0, 200);
      return { name, days: days.length ? [...new Set(days)] : null, off };
    })
    .filter((s) => s.name);
}

export const schedulesOn = (st: Record<string, unknown>) => st.staffSchedulesOn === true;

const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** false when the person's schedule says they are off that day; true otherwise (also with no schedule line). */
export function worksOn(list: Schedule[], name: string | null | undefined, iso: string): boolean {
  const s = list.find((x) => x.name.toLowerCase() === String(name ?? "").trim().toLowerCase());
  if (!s) return true;
  if (s.off.includes(iso)) return false;
  return s.days === null || s.days.includes(weekday(iso));
}

/** Who works on a day, from the people given (names), when schedules are on. */
export const workingOn = (list: Schedule[], names: string[], iso: string) => names.filter((n) => worksOn(list, n, iso));

/** Admin idea #5 (Dec 4, 2026): the grid editor writes the same text back, one line per person. */
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function formatSchedules(list: Schedule[]): string {
  return list
    .filter((s) => s.name.trim() && !/[:|<>\n]/.test(s.name))
    .map((s) => {
      const days = s.days && s.days.length < 7 ? [...s.days].sort((a, b) => a - b).map((d) => DAY_NAMES[d]).join(", ") : "";
      const off = [...new Set(s.off.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
      return `${s.name.trim()}: ${days}${off.length ? ` | off ${off.join(", ")}` : ""}`.trimEnd();
    })
    .join("\n");
}
/** Admin idea #5: the grid editor page (Off = the schedules are edited as text in All Settings, as today). */
export const scheduleEditorOn = (st: Record<string, unknown>) => st.staffScheduleEditorOn === true;
/** Admin idea #5: with schedules on, refuse a stop for someone off that day (Off = save with a note, as today). */
export const scheduleBlocksOff = (st: Record<string, unknown>) => schedulesOn(st) && st.staffScheduleBlockOff === true;

/** Admin idea #5: read the grid form (fields "name.N", "day.N" ticks 0-6, "off.N" dates) into schedules. */
export function schedulesFromForm(f: { get(k: string): unknown; getAll(k: string): unknown[] }, count: number): Schedule[] {
  const out: Schedule[] = [];
  for (let i = 0; i < Math.min(count, 200); i++) {
    const name = String(f.get(`name.${i}`) ?? "").trim().slice(0, 60);
    if (!name || /[:|<>\n]/.test(name)) continue;
    const days = [...new Set(f.getAll(`day.${i}`).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
    const off = (String(f.get(`off.${i}`) ?? "").match(/\d{4}-\d{2}-\d{2}/g) ?? []).slice(0, 200);
    out.push({ name, days: days.length === 7 || !days.length ? null : days, off });
  }
  return out;
}
