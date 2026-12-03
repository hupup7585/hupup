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
