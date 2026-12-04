/** Audit (Dec 3, 2026, Other): delivery time is typed by staff ("10:00", "9:00 AM", "2pm"), so it is compared as minutes of
 * the day, not as text ("10:00 AM" sorted before "9:00 AM"). A time that cannot be read sorts last. */
export function minutesOf(t: string | null | undefined): number {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(String(t ?? ""));
  if (!m) return 24 * 60;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (h > 23 || min > 59 || (ap && (h < 1 || h > 12))) return 24 * 60;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  return h * 60 + min;
}
