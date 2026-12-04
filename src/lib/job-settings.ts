/**
 * Item 70 (new plan, Abraham, Dec 2, 2026): System status > Jobs. Each scheduled job On/Off, the weekly backup day, how
 * many days deleted voicemails are kept (30), and who is emailed when a job fails (blank = the Owner's email).
 * Jobs that protect money or customers' bookings stay on (locked, rule R7). The run time is set by the hosting plan
 * (one daily run at 9:00 AM UTC on the free plan, plus the 5-minute free scheduler), so it is locked too.
 */
type St = Record<string, unknown> | null | undefined;

export const JOB_LIST = [
  { name: "Release ended holds", locked: "Frees stock the moment a hold ends; turning it off could block bookings." },
  { name: "Staff holds whose time is up", locked: "Frees stock held by staff; turning it off could block bookings." },
  { name: "Phone hang-up checks", locked: "Checks card payments when a caller hung up; protects customers' money." },
  { name: "Unmatched phone charges", locked: "Tells the Owner about a phone card charge on no order (it has its own switch in Payments, Off by default); never moves money." },
  { name: "Payment checks", locked: "Runs only the payment checks switched on in Payments (Sola health check, daily money check, daily export, yearly card security reminder), all Off by default; never moves money." },
  { name: "Sola helper key change", locked: "Changes the Sola listening helper's key every few days (Payments, 45 to start); calls on the line keep working. Never moves money." },
  { name: "Sola word listener safety check", locked: "Checks each payment paid on Sola's spoken approval against Sola's own report and emails the Owner on a mismatch; never voids or moves money." },
  { name: "Phone card tries never checked", locked:"Checks card payments that were never confirmed; protects customers' money." },
  { name: "Sola sales not on their order", locked: "Matches card payments to their orders; protects money." },
  // Sola auto-match (Abraham, Dec 3, 2026): its own switch is in Payments (Sola Auto-Match, On)
  { name: "Sola auto-match", locked: "Matches a Card Approved order to its Sola sale; protects money. It has its own switch in Payments; never moves money." },
  { name: "Card Approved banners on orders paid in full", locked: "" },
  { name: "info@ emails digest text", locked: "" }, // decided item A25 (does nothing unless a digest is chosen)
  { name: "Voicemail alerts safety net", locked: "" },
  { name: "Erase deleted voicemails after 30 days", locked: "" },
  { name: "Held promotional texts", locked: "" },
  { name: "Held texts", locked: "" },
  { name: "Order emails held for Shabbos", locked: "" }, // deep check W-03 (only while order emails are held)
  { name: "New-device alerts held for Shabbos", locked: "" },
  { name: "Scheduled emails", locked: "" },
  { name: "Your own triggers", locked: "" }, // deep check A-23
  { name: "Review requests", locked: "" }, // deep check A-20
  { name: "After-sale messages", locked: "" }, // Dec 4, 2026: survey, add-on suggestion, referral invitation (each Off by default)
  { name: "Staff shift reminder texts", locked: "" }, // A47 (Off unless Minutes Before is set)
  { name: "Address re-checks", locked: "" },
  { name: "JOIN invitations", locked: "" },
  { name: "Weekly backup by email", locked: "" },
  { name: "Failed texts and emails report", locked: "" }, // audit Dec 2, 2026: it ran but could not be turned off
  { name: "No email received at info@", locked: "" }, // O-13 (its alert is off by default)
  { name: "Weather alerts on booked days", locked: "" }, // O52 (off by default: weatherAlertsOn)
  { name: "Wind alerts on booked days", locked: "" }, // plan O52 wind (off by default: weatherAlertsOn + weatherWindMph)
  { name: "Rain alerts the day before", locked: "" }, // Website W5 (off by default: rainAlert)
  { name: "Safety rules signing links", locked: "" }, // Website W2 (off by default: safetyRulesOnline)
  { name: "Website gift cards to issue", locked: "" }, // Website W3 (off by default: siteGiftCardsOn)
  { name: "Quote reminders sent automatically", locked: "" }, // ideas list #9 (off by default: quoteAutoRemindOn)
  { name: "Website waitlist", locked: "" }, // ideas list #13 (off by default: siteWaitlistOn)
  { name: "Budget alerts", locked: "" }, // plan O60 (off by default: budgetAlertsOn)
  { name: "Google Calendar sync", locked: "" }, // CR-B133, A786-A788 (off by default: calendarSyncOn)
  { name: "Problems summary and error log clean-up", locked: "" }, // O-21 (the summary is off by default)
  { name: "Daily money summary", locked: "" }, // Books deep check B-41: the Owner's daily money email (Off to start under Owner alerts)
  { name: "Orders missing from the books", locked: "" }, // Books deep check BK-09 (Off to start under Books Options)
  { name: "Scheduled Books report emails", locked: "" }, // Books Spec P3-16 (nothing is sent until the Owner lists reports in Books Options)
  { name: "Books alerts email", locked: "" }, // Q17 (nothing is sent until the Owner chooses it in Books Options)
  { name: "Time-limited staff access", locked: "Ends staff access on the last day the Owner set; turning it off would leave that access open." }, // new plan WF-13-6
  { name: "Scheduled prices", locked: "" }, // new plan WF-6-1 // audit Dec 2, 2026: it ran but could not be turned off
  { name: "Erase old call events", locked: "" }, // deep check Dec 2 item 30 (does nothing while its days are 0)
  { name: "Google voice check", locked: "" }, // deep check Dec 2 item 27 (does nothing while its switch is off)
  { name: "Slow or failed phone steps email", locked: "" }, // deep check Dec 2 item 28
  { name: "Old call recordings", locked: "" }, // new plan C3 (does nothing while its days are 0)
  { name: "Balance due after a deposit", locked: "" }, // Books request B-20 (Dec 3, 2026): emails the Owner only; does nothing while deposits are off
  { name: "Payment reminders", locked: "" }, // Complete Rental System #75-#79: emails only, never charges; does nothing while Payment Reminder Emails is Off
] as const;

/** "Release ended holds (every 3 hours)" -> "Release ended holds". */
export const jobBase = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").trim();

export function jobsOff(st: St): string[] {
  let v: unknown = st?.jobsOff;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const allowed = new Set<string>(JOB_LIST.filter((j) => !j.locked).map((j) => j.name));
  return [...new Set(v.map(String))].filter((n) => allowed.has(n));
}

export const isJobOff = (name: string, st: St) => jobsOff(st).includes(jobBase(name));

/**
 * Decided item O23 alternative (Abraham, Nov 26, 2026: timed jobs every 3 hours): a job of its own may run less often
 * (jobEveryHours, {"job name": hours}); blank = every run, as today. Jobs that protect stock or money are never slowed.
 */
export function jobEveryHours(st: St): Record<string, number> {
  let v: unknown = st?.jobEveryHours;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const allowed = new Set<string>(JOB_LIST.filter((j) => !j.locked).map((j) => j.name));
  const out: Record<string, number> = {};
  for (const [k, h] of Object.entries(v as Record<string, unknown>)) if (allowed.has(k) && Number.isInteger(Number(h)) && Number(h) >= 1 && Number(h) <= 168) out[k] = Number(h);
  return out;
}
export function checkJobEveryHours(raw: string): string | null {
  if (!raw.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "The job hours could not be read.";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "The job hours could not be read.";
  const names = new Set<string>(JOB_LIST.filter((j) => !j.locked).map((j) => j.name));
  for (const [k, h] of Object.entries(v as Record<string, unknown>)) {
    if (!names.has(k)) return `"${k}" is not a job that can be slowed.`;
    if (!Number.isInteger(Number(h)) || Number(h) < 1 || Number(h) > 168) return `${k}: write whole hours from 1 to 168.`;
  }
  return null;
}

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const backupDay = (st: St) => (WEEKDAY_NAMES as readonly string[]).includes(String(st?.backupWeekday ?? "")) ? String(st?.backupWeekday) : "Sunday";

/**
 * Audit Dec 2, 2026: the weekly backup is due today when today is the Owner's backup day, or when the backup day (up to
 * 3 days back: Yom Tov next to Shabbos) and every day since fell on Shabbos or Yom Tov at run time. Never during one:
 * the daily run is at 4:00 or 5:00 AM New York, so a Saturday (or Yom Tov) backup day used to email during it.
 */
/**
 * Phase 1 item O23 (Website-First p9 §14 "Daily automated backups"; Complete Rental System p16 "Back up the database
 * daily at minimum"; checklist 730, 844). Abraham's decision (item 70) stays the default: weekly on the backup day.
 * "daily" (off until chosen in All Settings): every day that is not Shabbos or Yom Tov.
 */
export function backupDueHow(how: unknown, now: Date, want: string, isRest: (d: Date) => boolean): boolean {
  return how === "daily" ? !isRest(now) : backupDue(now, want, isRest);
}

export function backupDue(now: Date, want: string, isRest: (d: Date) => boolean): boolean {
  if (isRest(now)) return false;
  const weekday = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long" });
  for (let i = 0; i <= 3; i++) {
    const d = new Date(now.getTime() - i * 86_400_000);
    if (i > 0 && !isRest(d)) return false;
    if (weekday(d) === want) return true;
  }
  return false;
}

export function voicemailKeepDays(st: St): number {
  const n = Number(String(st?.voicemailKeepDays ?? "").trim());
  return Number.isInteger(n) && n >= 7 && n <= 365 ? n : 30;
}

/** Who is emailed when a job fails: the Owner's list from Admin, else the Owner's email. */
export function jobFailureEmails(st: St, ownerEmail: string | null | undefined): string[] {
  const list = String(st?.jobFailureEmails ?? "")
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  return list.length ? [...new Set(list)].slice(0, 5) : ownerEmail ? [ownerEmail] : [];
}

/** The settings once, for a job run (never fails a job: defaults when the settings can't be read). */
export async function jobSettings(): Promise<Record<string, unknown>> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return (await getSettings()) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}
