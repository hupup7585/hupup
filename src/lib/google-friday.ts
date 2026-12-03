import type { OpeningHoursSpec } from "@/lib/business-hours";

/**
 * WB-53 (repo 98 / E18, Dec 2, 2026): Friday in Google's business hours (LocalBusiness openingHoursSpecification).
 *  - "out" (today): Friday left out (it closes at chatzos, which moves every week).
 *  - "earliest": Friday listed with a fixed closing, the earliest chatzos of the coming year (never later than true).
 *  - "weekly": Friday listed with this coming Friday's chatzos, worked out when the page is built (the home page is
 *    rebuilt at least hourly), so Google always reads this week's time. No Google key or paid service needed.
 * Opening time: the office's Friday opening from the Hours page.
 */
const hhmm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const isoNY = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function nextFriday(now: Date): string {
  const iso = isoNY(now);
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

export function fridaySpec(mode: string, s: Record<string, unknown>, chatzosOn: (iso: string) => Date, now = new Date()): OpeningHoursSpec | null {
  if (mode !== "earliest" && mode !== "weekly") return null;
  const open = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.hoursFridayOpen ?? "")) ? String(s.hoursFridayOpen) : "10:30";
  let close: string;
  if (mode === "weekly") close = hhmm(chatzosOn(nextFriday(now)));
  else {
    const first = new Date(`${nextFriday(now)}T12:00:00Z`);
    let min = "23:59";
    for (let w = 0; w < 53; w++) {
      const iso = new Date(first.getTime() + w * 7 * 86_400_000).toISOString().slice(0, 10);
      const t = hhmm(chatzosOn(iso));
      if (t < min) min = t;
    }
    close = min;
  }
  return close > open ? { "@type": "OpeningHoursSpecification", dayOfWeek: "Friday", opens: open, closes: close } : null;
}

/** The Friday line for the website's business details (Admin choice siteGoogleFriday; out = none, as today). */
export async function googleFridaySpec(s: Record<string, unknown>, now = new Date()): Promise<OpeningHoursSpec | null> {
  const mode = String(s.siteGoogleFriday ?? "out");
  if (mode !== "earliest" && mode !== "weekly") return null;
  const { chatzosOn } = await import("@/lib/jewish-calendar");
  return fridaySpec(mode, s, (iso) => chatzosOn(iso, s as never), now);
}
