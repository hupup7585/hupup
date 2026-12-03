/**
 * Payment reminder emails (Website-First specification p7 and p8; Complete Rental System p26 #75-#79): the plain rules,
 * with no database, so the settings list can check a typed value with the same limits the job uses.
 *  - paymentRemindersOn: Off to start. Off = nothing runs, no button, no line (as today).
 *  - paymentReminderDays: days before the balance due day ("3,1"); 0 = on the day; a minus number = after it.
 *  - paymentReminderMax: the most reminders the daily job sends for one order (1 to 5).
 *  - paymentReminderSubject / paymentReminderWords: the approved words (only through Approve on the draft words form).
 * Messages only: a reminder never charges, voids, cancels or forfeits anything.
 */
import { cleanWords } from "@/lib/draft-words";
import { balanceDueDate, depositActive } from "@/lib/deposit-rules";

type St = Record<string, unknown> | null | undefined;

export const REMINDER_DAY_MIN = -30;
export const REMINDER_DAY_MAX = 60;

/** The days, or null when the list is not valid (whole numbers from -30 to 60, separated by commas, at most 10). */
export function parseReminderDays(v: unknown): number[] | null {
  const parts = String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.length > 10) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^-?\d{1,2}$/.test(p)) return null;
    const n = Number(p);
    if (n < REMINDER_DAY_MIN || n > REMINDER_DAY_MAX) return null;
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => b - a);
}

export function reminderDaysProblem(v: string): string | null {
  return parseReminderDays(v) ? null : "Enter whole days from -30 to 60 separated by commas, for example 3,1 (0 = on the due day, -2 = two days after). Up to 10 days.";
}

export const reminderDays = (st: St): number[] => parseReminderDays(st?.paymentReminderDays) ?? [3, 1];

export function reminderMax(st: St): number {
  const n = Number(String(st?.paymentReminderMax ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 2;
}

export const remindersOn = (st: St): boolean => st?.paymentRemindersOn === true || String(st?.paymentRemindersOn ?? "") === "true";

/** The approved subject and words (a draft never counts). */
export const approvedReminder = (st: St) => ({ subject: cleanWords(st?.paymentReminderSubject).replace(/\s*\n\s*/g, " "), words: cleanWords(st?.paymentReminderWords) });

/** On, with approved subject and words: only then is anything sent or shown. */
export function remindersReady(st: St): boolean {
  if (!remindersOn(st)) return false;
  const a = approvedReminder(st);
  return a.subject !== "" && a.words !== "";
}

/** The day the balance is due: the deposit balance day while deposits are used, otherwise the delivery day. */
export function reminderDueDay(eventDate: string, st: St): string {
  return depositActive(st) ? balanceDueDate(eventDate, st) : eventDate;
}

const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The send days for a due day, earliest first. */
export function reminderSchedule(dueDay: string, st: St): string[] {
  return reminderDays(st).map((d) => shift(dueDay, d)).sort();
}

/** The approved words with {order}, {balance}, {date} and {link} filled in. */
export function fillReminder(text: string, v: { order: string; balanceCents: number; date: string; link: string }): string {
  return text
    .replace(/\{order\}/g, v.order)
    .replace(/\{balance\}/g, `$${(v.balanceCents / 100).toFixed(2)}`)
    .replace(/\{date\}/g, v.date)
    .replace(/\{link\}/g, v.link);
}
