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
  { name: "Phone card tries never checked", locked: "Checks card payments that were never confirmed; protects customers' money." },
  { name: "Sola sales not on their order", locked: "Matches card payments to their orders; protects money." },
  { name: "Voicemail alerts safety net", locked: "" },
  { name: "Erase deleted voicemails after 30 days", locked: "" },
  { name: "Held promotional texts", locked: "" },
  { name: "Held texts", locked: "" },
  { name: "New-device alerts held for Shabbos", locked: "" },
  { name: "Scheduled emails", locked: "" },
  { name: "Address re-checks", locked: "" },
  { name: "JOIN invitations", locked: "" },
  { name: "Weekly backup by email", locked: "" },
  { name: "Failed texts and emails report", locked: "" }, // audit Dec 2, 2026: it ran but could not be turned off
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

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const backupDay = (st: St) => (WEEKDAY_NAMES as readonly string[]).includes(String(st?.backupWeekday ?? "")) ? String(st?.backupWeekday) : "Sunday";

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
