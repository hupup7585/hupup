import { addDaysISO, dayInfo, localISO, lineOverrideFor, overrideFor, bookingLock, isShabbosOrYomTov, sunsetOn, TIME_ZONE, type CalendarSettings } from "@/lib/jewish-calendar";
import { fixedFromISO } from "@/lib/hup-calendar/hebrew-date";
import { holidaysOn } from "@/lib/hup-calendar/holidays";

/**
 * Hours (Abraham, Nov 25, 2026, 4:54 and 4:56 PM): one place in Admin for every ringing line's hours and the website /
 * office hours. Each line has a weekly schedule (any number of time windows per day, or closed; Friday may end at
 * chatzos), Chanukah and Chol Hamoed rules (same as the weekday or their own windows), date overrides, and an on/off
 * switch. Lines can be put in a named group: one schedule and one switch for every line in it. Shabbes, Yom Tov,
 * Purim and Tisha B'Av are always closed; Admin's own closed days (Business hours & holidays) close every line too.
 * Stored in the setting `hoursSchedules` (JSON). Saving takes effect on the next call or page view; no deploy.
 */

export const LINE_IDS = ["cs", "problems", "delivery", "operator", "schools", "office"] as const;
export type LineId = (typeof LINE_IDS)[number];
export const LINE_LABEL: Record<LineId, string> = {
  cs: "Customer service (main menu key 3 and bookings menu key 0)",
  problems: "Problems during a rental (main menu key 4)",
  delivery: "Delivery and pickup (main menu key 5)",
  operator: "Operator (main menu key 0)",
  schools: "Schools and organizations (bookings menu key 9)",
  office: "Website and office hours (website hours, main menu key 7, office open or closed)",
};
/** Which schedule each ring line follows (ring key = the internal key used by the phone line). */
export const RING_KEY_LINE: Record<string, LineId> = { "4": "cs", "5": "problems", "6": "delivery", "0": "operator", "8": "schools", "2": "office" };

export type Win = { from: string; to: string }; // "HH:MM"; `to` may be "chatzos" or "season" (Friday)
export type Day = { closed: boolean; windows: Win[] };
export type HolidayRule = { same: boolean; windows: Win[] };
export type DateOverride = { from: string; to: string; closed: boolean; windows: Win[]; note?: string };
/**
 * A Friday that ends at a set time by season (Abraham, Nov 26, 2026, the Operator): winter = Eastern Standard Time
 * (from the first Sunday of November), summer = Eastern Daylight Time (from the second Sunday of March), by the real
 * America/New_York clock rules. A Friday window ending at "season" closes at the time in effect that day.
 */
export type FridaySeason = { winter: string; summer: string };
export type Schedule = { days: Record<"0" | "1" | "2" | "3" | "4" | "5" | "6", Day>; chanukah: HolidayRule; cholHamoed: HolidayRule; overrides: DateOverride[]; fridaySeason?: FridaySeason; closedShushanPurim?: boolean };
export type LineEntry = { schedule: Schedule; on: boolean };
export type Group = { id: string; name: string; members: LineId[]; schedule: Schedule; on: boolean };
export type HoursData = { lines: Record<LineId, LineEntry>; groups: Group[]; operatorFridaySeason?: boolean };

/** The Operator's Friday closing by season (Abraham, Nov 26, 2026): 3:00 PM in winter, 4:00 PM in summer. */
export const OPERATOR_FRIDAY_SEASON: FridaySeason = { winter: "15:00", summer: "16:00" };

/** "winter" while New York is on standard time (EST), "summer" on daylight time (EDT), at this moment. */
export function seasonAt(at: Date): "winter" | "summer" {
  const jan = new Date(Date.UTC(at.getUTCFullYear(), 0, 1));
  const offset = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName: "longOffset" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value ?? "";
    const r = /GMT([+-])(\d{2}):?(\d{2})?/.exec(p);
    return r ? (r[1] === "-" ? -1 : 1) * (Number(r[2]) * 60 + Number(r[3] ?? 0)) : 0;
  };
  return offset(at) > offset(jan) ? "summer" : "winter";
}

/** The closing time a "season" Friday window has on that day. */
export function seasonClose(sch: Pick<Schedule, "fridaySeason">, at: Date): string | null {
  return sch.fridaySeason ? sch.fridaySeason[seasonAt(at)] : null;
}

type HoursInput = CalendarSettings & { hoursSchedules?: string; hoursMonThu?: string; hoursSunday?: string; hoursFridayOpen?: string; hoursCholHamoed?: string; hoursChanukah?: string };

const win = (r: string): Win[] => {
  const [from, to] = r.split("-");
  return from && to ? [{ from: from.trim(), to: to.trim() }] : [];
};
const open = (windows: Win[]): Day => ({ closed: windows.length === 0, windows });
const CLOSED: Day = { closed: true, windows: [] };

function week(sunThu: Win[], friday: Win[], sunday = sunThu): Schedule["days"] {
  return { "0": open(sunday), "1": open(sunThu), "2": open(sunThu), "3": open(sunThu), "4": open(sunThu), "5": open(friday), "6": CLOSED };
}

/** The values decided so far (Abraham, Nov 25, 2026): used until the Owner saves the Hours page. */
export function defaultHours(s: HoursInput): HoursData {
  const fri = [{ from: s.hoursFridayOpen || "10:30", to: "chatzos" }];
  const office: Schedule = {
    days: week(win(s.hoursMonThu || "10:30-19:00"), fri, win(s.hoursSunday || "11:30-19:00")),
    chanukah: { same: false, windows: win(s.hoursChanukah || "10:30-22:30") },
    cholHamoed: { same: false, windows: win(s.hoursCholHamoed || "10:30-22:30") },
    overrides: [],
  };
  const cs: Schedule = {
    days: week([{ from: "11:00", to: "14:00" }, { from: "19:30", to: "22:00" }], [{ from: "11:00", to: "chatzos" }]),
    chanukah: { same: true, windows: [] },
    cholHamoed: { same: true, windows: [] },
    overrides: [],
  };
  const staff = (): Schedule => ({
    days: week([{ from: "10:00", to: "19:00" }], fri),
    chanukah: { same: false, windows: [{ from: "09:00", to: "22:30" }] },
    cholHamoed: { same: false, windows: [{ from: "09:00", to: "22:30" }] },
    overrides: [],
  });
  const copy = (x: Schedule): Schedule => JSON.parse(JSON.stringify(x));
  return {
    lines: { cs: { schedule: cs, on: true }, problems: { schedule: staff(), on: true }, delivery: { schedule: staff(), on: true }, operator: { schedule: copy(office), on: true }, schools: { schedule: copy(office), on: true }, office: { schedule: office, on: true } },
    groups: [],
  };
}

/** The saved hours (or the defaults), checked so a bad value can never break the phone line. */
export function loadHours(s: HoursInput): HoursData {
  const def = defaultHours(s);
  let saved: Partial<HoursData> = {};
  try {
    saved = JSON.parse(s.hoursSchedules || "{}");
  } catch {
    saved = {};
  }
  const lines = { ...def.lines };
  for (const id of LINE_IDS) {
    const e = saved.lines?.[id];
    if (e && validSchedule(e.schedule)) lines[id] = { schedule: e.schedule, on: e.on !== false };
  }
  // The Operator's Friday ends by season, not at Chatzos (Abraham, Nov 26, 2026): once, on the saved hours; the opening
  // time and every other line stay as they are. After that the Owner's own choice on the Hours page is kept.
  // Closed on Shushan Purim (Abraham, Nov 26, 2026), every year by the Hebrew calendar: customer service ticked,
  // every other block not, until the Owner changes it on the Hours page
  for (const id of LINE_IDS) {
    const sch = lines[id].schedule;
    if (sch.closedShushanPurim === undefined) lines[id] = { ...lines[id], schedule: { ...sch, closedShushanPurim: id === "cs" } };
  }
  if (!saved.operatorFridaySeason) {
    const op = lines.operator.schedule;
    const fri = op.days["5"];
    lines.operator = {
      ...lines.operator,
      schedule: { ...op, fridaySeason: { ...OPERATOR_FRIDAY_SEASON }, days: { ...op.days, "5": { ...fri, windows: fri.windows.map((w) => (w.to.trim().toLowerCase() === "chatzos" ? { ...w, to: "season" } : w)) } } },
    };
  }
  const seen = new Set<LineId>();
  const groups: Group[] = [];
  for (const g of saved.groups ?? []) {
    if (!g || !validSchedule(g.schedule)) continue;
    const members = (g.members ?? []).filter((m): m is LineId => (LINE_IDS as readonly string[]).includes(m) && !seen.has(m as LineId));
    members.forEach((m) => seen.add(m));
    if (members.length) groups.push({ id: String(g.id), name: String(g.name || "Group"), members, schedule: { ...g.schedule, closedShushanPurim: g.schedule.closedShushanPurim ?? false }, on: g.on !== false });
  }
  return { lines, groups, operatorFridaySeason: true };
}

function validSchedule(x: unknown): x is Schedule {
  const s = x as Schedule;
  return Boolean(s && s.days && ["0", "1", "2", "3", "4", "5", "6"].every((d) => s.days[d as "0"] && Array.isArray(s.days[d as "0"].windows)) && s.chanukah && s.cholHamoed && Array.isArray(s.overrides));
}

/** The schedule and switch a line follows: its group's when it is in one, else its own. */
export function effectiveLine(data: HoursData, id: LineId): LineEntry & { group: Group | null } {
  const g = data.groups.find((x) => x.members.includes(id)) ?? null;
  return g ? { schedule: g.schedule, on: g.on, group: g } : { ...data.lines[id], group: null };
}

const mins = (hhmm: string): number | null => {
  const r = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return r ? Number(r[1]) * 60 + Number(r[2]) : null;
};
function localMinutes(at: Date) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).split(":").map(Number);
  return h * 60 + m;
}
const dow = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
/** A yes / no switch; missing means its starting value. */
const onSwitch = (v: string | undefined, start: "yes" | "no") => String(v ?? start).trim().toLowerCase() === "yes";
const holidayKeys = (iso: string) => holidaysOn(fixedFromISO(iso)).map((e) => ({ key: e.key, flags: e.flags }));

/** BK-10: "Purim: 19:00-21:00" / "Tisha B'Av: closed", one per line; null when the text is not right. */
export function parseHolidayEveHours(text: string): Record<"purim" | "tishaBav", Win[] | "closed"> | null {
  const out: Record<string, Win[] | "closed"> = {};
  for (const line of String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(purim|tisha b'?av)\s*:\s*(closed|(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2}))$/i.exec(line);
    if (!m) return null;
    const key = /^purim/i.test(m[1]) ? "purim" : "tishaBav";
    if (/^closed$/i.test(m[2])) out[key] = "closed";
    else {
      const a = mins(m[3]);
      const b = mins(m[4]);
      if (a === null || b === null || a >= b || b > 24 * 60) return null;
      out[key] = [{ from: m[3], to: m[4] }];
    }
  }
  return out as Record<"purim" | "tishaBav", Win[] | "closed">;
}

/** BK-10: on the evening before a closed Purim or Tisha B'Av, "closed", that evening's own windows, or null (as today). */
function holidayEveRule(iso: string, at: Date, s: CalendarSettings): Win[] | "closed" | null {
  const rule = String(s.holidayEveBefore ?? "");
  if (!rule) return null;
  const next = holidayKeys(addDaysISO(iso, 1));
  const which = next.some((k) => k.key === "Purim") && onSwitch(s.closePurim, "yes") ? "purim" : next.some((k) => k.key.startsWith("Tish'a B'Av")) && onSwitch(s.closeTishaBav, "yes") ? "tishaBav" : null;
  if (!which) return null;
  const sunset = sunsetOn(iso, s);
  if (rule === "closedAtSunset") return at >= sunset ? "closed" : null;
  if (rule === "ownHours") {
    const own = parseHolidayEveHours(String(s.holidayEveHours ?? ""))?.[which];
    if (!own || at < sunset) return null;
    return own;
  }
  return null;
}

/** Is a schedule open at this moment (Eastern time)? */
export function scheduleOpenNow(sch: Schedule, at: Date, s: CalendarSettings): boolean {
  const iso = localISO(at);
  const now = localMinutes(at);
  const info = dayInfo(iso, s);
  const inWindows = (ws: Win[]) =>
    ws.some((w) => {
      const from = mins(w.from);
      const end = w.to.trim().toLowerCase();
      const chatzos = end === "chatzos";
      // A season Friday (the Operator): 3 PM in winter, 4 PM in summer; always before candle lighting in Monroe, NY,
      // so the Erev Shabbes Chatzos close does not cut it short
      const season = end === "season" ? seasonClose(sch, at) : null;
      const to = chatzos ? 24 * 60 : end === "season" ? (season ? mins(season) : null) : mins(w.to);
      if (from === null || to === null || now < from || now >= to) return false;
      if (chatzos && !info.closesAt) return false; // chatzos is only known on a day that closes early (Friday, Erev Yom Tov)
      if (season) seasonal = true;
      return true;
    });
  let seasonal = false;
  // never past the Erev close (chatzos or candle lighting). Deep check Nov 29 08:58 D12: a season Friday close is not cut
  // at chatzos, but it never runs into Shabbes or Yom Tov (a season close set after candle lighting)
  const cutoff = () => (seasonal ? !bookingLock(at, s).locked : !(info.closesAt && at >= info.closesAt));
  // Admin's own day (Business hours & holidays): closed closes every line; own hours apply to the office hours only
  const own = overrideFor(iso, s);
  if (own && !own.open) return false;
  // This schedule's own dates (a single day or a range)
  const o = sch.overrides.find((x) => x.from <= iso && iso <= (x.to || x.from));
  // Deep check Nov 29 03:00 T11: a schedule's own dates never open a line during Shabbes or Yom Tov (closed always)
  if (o) return !o.closed && !(info.closed && bookingLock(at, s).locked) && inWindows(o.windows) && cutoff();
  // BK-10: the evening before a closed Purim or Tisha B'Av
  const eve = holidayEveRule(iso, at, s);
  if (eve === "closed") return false;
  if (eve) return inWindows(eve) && cutoff();
  const d = dow(iso);
  // Books item 53 (Abraham, Dec 2, 2026): the Hours page switch closes every line on Mutze Shabbos and on the evening
  // after a Yom Tov (off to start: each line's own Mutze Shabbos hours, as before)
  const mutzeClosed = onSwitch(s.closeMutzeShabbos, "no");
  if (d === 6) {
    if (mutzeClosed) return false;
    // Saturday night (Motzei Shabbes) windows only once Shabbes (and any Yom Tov) is over
    const sat = sch.days["6"];
    return !sat.closed && !bookingLock(at, s).locked && inWindows(sat.windows);
  }
  // Abraham, Nov 30, 2026, 12:53 AM ET (final): the evening after a weekday Yom Tov ends is exactly like Saturday night
  // after Shabbos: Saturday night's hours and rule (open only once Yom Tov, and any second day or Shabbes, is over)
  if (isShabbosOrYomTov(iso) && !(own && !own.open)) {
    if (mutzeClosed) return false;
    const sat = sch.days["6"];
    return !sat.closed && !bookingLock(at, s).locked && inWindows(sat.windows);
  }
  // Shabbes, Yom Tov: closed until it is over by the clock (deep check T14 / U6, Nov 29, 2026): once a weekday Yom Tov
  // ends (and no second day or Shabbes follows), that evening's own hours apply, like Saturday night above. Before, the
  // whole date stayed closed, so customer service's 7:30-10 PM after Yom Tov went to voicemail.
  // Deep check Nov 29 14:58 V4: a day closed by an Admin calendar switch (Chol Hamoed, Chanukah, minor fasts, Lag
  // Ba'Omer) is closed all day; only Shabbes and Yom Tov open again by the clock once they are over (T14 above).
  if (info.closed && (bookingLock(at, s).locked || !isShabbosOrYomTov(iso))) return false;
  const keys = holidayKeys(iso);
  // the Owner can open one day (Business hours & holidays); Books item 53: or turn the switch off on the Hours page
  // (the same Purim / Tisha B'Av switches as Business hours & holidays; on to start, as before)
  if (!own?.open && keys.some((k) => (k.key === "Purim" && onSwitch(s.closePurim, "yes")) || (k.key.startsWith("Tish'a B'Av") && onSwitch(s.closeTishaBav, "yes")))) return false;
  if (sch.closedShushanPurim && keys.some((k) => k.key === "Shushan Purim")) return false; // 15 Adar (Adar II in a leap year), this block only
  const cholHamoed = keys.some((k) => k.flags.includes("CHOL_HAMOED"));
  const chanukah = d !== 5 && keys.some((k) => k.key.startsWith("Chanukah"));
  const rule = cholHamoed && d !== 5 ? sch.cholHamoed : chanukah ? sch.chanukah : null;
  const ws = rule && !rule.same ? rule.windows : sch.days[String(d) as "0"].closed ? [] : sch.days[String(d) as "0"].windows;
  return inWindows(ws) && cutoff();
}

/** Is this line open right now (its switch on and inside its hours)? */
export function lineOpen(data: HoursData, id: LineId, at: Date, s: CalendarSettings): boolean {
  const e = effectiveLine(data, id);
  if (!e.on) return false;
  // Books item 54 (Abraham, Dec 2, 2026): an Owner's day on Business hours & holidays for some lines only: closed
  // closes those lines all day; open with hours rings them in those hours (never during Shabbos or Yom Tov); open with
  // no hours follows the line's own hours. Other lines, and bookings, follow the calendar as usual.
  const mine = lineOverrideFor(localISO(at), s);
  if (mine && mine.lines.includes(id)) {
    if (!mine.open) return false;
    if (mine.hours) {
      const [from, to] = mine.hours.split("-");
      return !bookingLock(at, s).locked && scheduleOpenNow({ ...e.schedule, overrides: [{ from: localISO(at), to: "", closed: false, windows: [{ from, to }] } satisfies DateOverride] }, at, s);
    }
  }
  return scheduleOpenNow(e.schedule, at, s);
}

/** Times in plain words: "11 AM", "7:30 PM", "Chatzos". */
export function timeWords(hhmm: string): string {
  if (hhmm.trim().toLowerCase() === "chatzos") return "Chatzos";
  if (hhmm.trim().toLowerCase() === "season") return "the season's closing time";
  const m = mins(hhmm);
  if (m === null) return hhmm;
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${((h + 11) % 12) + 1}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}
const winWords = (ws: Win[]) => ws.map((w) => `${timeWords(w.from)}-${timeWords(w.to)}`).join(" and ");

/** Sunday to Thursday grouped where the hours are the same, then Friday (and Saturday night when open). */
function grouped(sch: Schedule, words: (d: Day) => string, names: string[], dash: string): [string, string][] {
  const out: [string, string][] = [];
  let i = 0;
  while (i < 5) {
    const w = words(sch.days[String(i) as "0"]);
    let j = i;
    while (j + 1 < 5 && words(sch.days[String(j + 1) as "0"]) === w) j++;
    if (w) out.push([j > i ? `${names[i]}${dash}${names[j]}` : names[i], w]);
    i = j + 1;
  }
  for (const d of [5, 6]) {
    const w = words(sch.days[String(d) as "0"]);
    if (w) out.push([names[d], w]);
  }
  return out;
}

/** A schedule in one line, e.g. "Sunday-Thursday 11 AM-2 PM and 7:30 PM-10 PM; Friday 11 AM-Chatzos". */
export function scheduleWords(sch: Schedule): string {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Mutze Shabbos"];
  return grouped(sch, (d) => (d.closed ? "" : winWords(d.windows)), names, "-")
    .map(([day, w]) => `${day} ${w}`)
    .join("; ");
}

/** Website / office hours as "Day: hours" lines (the website Hours card and main menu key 7). */
export function officeLines(sch: Schedule, at: Date = new Date()): string[] {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Mutze Shabbos"];
  // A season Friday (Abraham, Nov 26, 2026: the office closes Friday with customer service) shows the time in effect
  // now, e.g. "3:00 PM" in winter, so the website never shows new words
  const end = (to: string) => (to.trim().toLowerCase() === "season" ? (seasonClose(sch, at) ?? to) : to);
  const words = (d: Day) => (d.closed ? "" : d.windows.map((w) => `${dashTime(w.from)} - ${dashTime(end(w.to))}`).join(", "));
  return grouped(sch, words, names, " - ").map(([day, w]) => `${day}: ${w}`);
}
/**
 * Customer service hours as "Day: hours" lines, for the website's Our Hours card and footer (Abraham, Dec 3, 2026:
 * "Make the hour should only shows the customer service open hours"), e.g.
 * "Sunday - Thursday: 11:00 AM - 2:00 PM and 7:30 PM - 10:30 PM" and "Friday: 10:30 AM - the season's closing time".
 * The same words the Customer Service row said, in the card's row style.
 */
/** Abraham's words for a window that ends at the season's closing time (Dec 3, 2026); Admin "siteSeasonCloseWords". */
export const SEASON_CLOSE_WORDS = "the season's closing time";
export function customerServiceLines(sch: Schedule, seasonWords: string = SEASON_CLOSE_WORDS): string[] {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Mutze Shabbos"];
  const end = (to: string) => (to.trim().toLowerCase() === "season" ? seasonWords.trim() || SEASON_CLOSE_WORDS : dashTime(to));
  const words = (d: Day) => (d.closed ? "" : d.windows.map((w) => `${dashTime(w.from)} - ${end(w.to)}`).join(" and "));
  return grouped(sch, words, names, " - ").map(([day, w]) => `${day}: ${w}`);
}
/** "10:30 AM", "7:00 PM", "Chatzos" (the website's existing style). */
function dashTime(hhmm: string) {
  if (hhmm.trim().toLowerCase() === "chatzos") return "Chatzos";
  if (hhmm.trim().toLowerCase() === "season") return "Season closing";
  const m = mins(hhmm);
  if (m === null) return hhmm;
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Every clock time said in a line of words ("11 AM", "7:30 PM"), as minutes after midnight, sorted. */
export function timesInWords(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM|a\.m\.|p\.m\.)/gi)) {
    let h = Number(m[1]) % 12;
    if (/^p/i.test(m[3])) h += 12;
    out.add(h * 60 + Number(m[2] ?? 0));
  }
  return [...out].sort((x, y) => x - y);
}
const norm2 = (t: string) => t.toLowerCase().replace(/[^a-z0-9:]+/g, " ").trim();

/**
 * The recorded hours line (the Bookings menu line 3c, book_r3c) against the saved Customer service hours (Abraham,
 * Nov 26, 2026): a red note only when they really differ, compared with the slot's current approved text and the
 * words its chosen recording was made for.
 */
export function recordedHoursWarnings(data: HoursData, line: { text: string; recordingWording?: string | null }): string[] {
  const out: string[] = [];
  const cs = effectiveLine(data, "cs").schedule;
  const sched = new Set<number>();
  for (const d of ["0", "1", "2", "3", "4"] as const) {
    if (cs.days[d].closed) continue;
    for (const w of cs.days[d].windows) for (const t of [w.from, w.to]) {
      const m = mins(t);
      if (m !== null) sched.add(m);
    }
  }
  const want = [...sched].sort((x, y) => x - y);
  const said = timesInWords(line.text);
  if (said.join(",") !== want.join(",")) {
    const words = (ms: number[]) => ms.map((m) => timeWords(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)).join(", ");
    out.push(`The recorded hours line says ${words(said) || "no times"}, but the Customer service hours (Sunday to Thursday) are ${words(want) || "closed"}. Ask for a new recording.`);
  }
  if (line.recordingWording && norm2(line.recordingWording) !== norm2(line.text)) out.push("The recording on the hours line was made for different words than its approved text. Ask for a new recording.");
  return out;
}

/* ---------- Admin: reading the Hours page form, groups ---------- */

/** "11:00-14:00, 19:30-22:00", "11 AM - 2 PM and 7:30 PM - 10 PM", "11:00-chatzos" or "Closed" -> windows (null = unclear). */
export function parseWindows(text: string, allowChatzos = false, allowSeason = false): Win[] | null {
  const t = text.trim();
  if (!t || /^closed$/i.test(t)) return [];
  const out: Win[] = [];
  for (const piece of t.split(/,|;|\band\b/i).map((x) => x.trim()).filter(Boolean)) {
    const se = /^(.+?)\s*(?:-|–|—|to)\s*season(?:\s+closing)?$/i.exec(piece);
    if (se) {
      if (!allowSeason) return null;
      const start = norm(`${se[1]}-23:59`);
      if (!start) return null;
      out.push({ from: start.split("-")[0], to: "season" });
      continue;
    }
    const ch = /^(.+?)\s*(?:-|–|—|to)\s*chatzos$/i.exec(piece);
    if (ch) {
      if (!allowChatzos) return null;
      const start = norm(`${ch[1]}-23:59`);
      if (!start) return null;
      out.push({ from: start.split("-")[0], to: "chatzos" });
      continue;
    }
    const r = norm(piece);
    if (!r) return null;
    const [from, to] = r.split("-");
    out.push({ from, to });
  }
  out.sort((a, b) => a.from.localeCompare(b.from));
  // Extra check N5: windows may not overlap ("11:00-14:00, 13:00-16:00" was spoken and shown twice over)
  for (let i = 1; i < out.length; i++) if (/^\d/.test(out[i - 1].to) && out[i].from < out[i - 1].to) return null;
  return out;
}
function norm(input: string): string | null {
  const parts = input.toLowerCase().replace(/\s+/g, "").replace(/–|—|to/g, "-").split("-").filter(Boolean);
  if (parts.length !== 2) return null;
  const toMin = (x: string): number | null => {
    const r = x.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
    if (!r) return null;
    let h = Number(r[1]);
    const m = Number(r[2] ?? 0);
    if (m > 59 || h > 23 || (r[3] && (h < 1 || h > 12))) return null;
    if (r[3] === "pm" && h !== 12) h += 12;
    if (r[3] === "am" && h === 12) h = 0;
    return h * 60 + m;
  };
  // Extra check N2: "1-4 pm" is 1 PM to 4 PM: a first time without AM/PM takes the second's when that keeps it earlier
  // ("11-2 pm" stays 11 AM to 2 PM)
  const suffix = parts[1].match(/(am|pm)$/)?.[1];
  const shared = suffix && !/(am|pm)$/.test(parts[0]) ? toMin(parts[0] + suffix) : null;
  const b = toMin(parts[1]);
  const a = shared !== null && b !== null && shared < b ? shared : toMin(parts[0]);
  if (a === null || b === null || b <= a) return null;
  const f = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  return `${f(a)}-${f(b)}`;
}
/**
 * A window that crosses midnight ("9 PM - 1 AM", "21:00-01:00"): refused when saving (Phone Line's report, Dec 1, 2026:
 * such a window would never be open, so the line, and bookings key 0, stayed closed all night). True when a piece reads
 * as two real times with the end at or before the start, so the Hours page can say why instead of "not clear".
 */
export function crossesMidnight(text: string): boolean {
  return text
    .split(/,|;|\band\b/i)
    .map((x) => x.trim())
    .filter(Boolean)
    .some((piece) => {
      const parts = piece.toLowerCase().replace(/\s+/g, "").replace(/–|—|to/g, "-").split("-").filter(Boolean);
      if (parts.length !== 2 || /chatzos|season/.test(parts[1])) return false;
      const t = (x: string): number | null => {
        const r = x.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
        if (!r) return null;
        let h = Number(r[1]);
        const m = Number(r[2] ?? 0);
        if (m > 59 || h > 23 || (r[3] && (h < 1 || h > 12))) return null;
        if (r[3] === "pm" && h !== 12) h += 12;
        if (r[3] === "am" && h === 12) h = 0;
        return h * 60 + m;
      };
      const a = t(parts[0]);
      const b = t(parts[1]);
      return a !== null && b !== null && b <= a && /(am|pm|:)/.test(parts[0] + parts[1]);
    });
}
export const MIDNIGHT_WORDS = "A time window can't run past midnight: end it by 11:59 PM (23:59), and put the hours after midnight on the next day.";

/** Windows back to the text the form shows. */
export const formatWindows = (ws: Win[]) => (ws.length ? ws.map((w) => `${w.from}-${w.to === "chatzos" ? "Chatzos" : w.to === "season" ? "Season closing" : w.to}`).join(", ") : "Closed");

/** Date overrides, one per line: "2026-12-24 closed Day off", "2026-12-24 to 2026-12-26 11:00-14:00 Busy week". */
export function parseDateOverrides(text: string): { list: DateOverride[]; error: string | null } {
  const list: DateOverride[] = [];
  for (const raw of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const r0 = /^(\d{4}-\d{2}-\d{2})(?:\s+(?:to|-)\s+(\d{4}-\d{2}-\d{2}))?\s+(closed|[0-9].*?)(?:\s+([A-Za-z].*))?$/i.exec(raw);
    if (!r0) return { list, error: `This date line is not clear: "${raw}". Example: 2026-12-24 closed Day off` };
    // Extra check N2: the hours are the longest run of words that reads as hours ("1-4 pm Chanukah party": hours
    // "1-4 pm", note "Chanukah party"); before, "pm" went into the note and the hours became 1 AM to 4 AM
    const r = [...r0];
    if (!/^closed$/i.test(r[3])) {
      const words = `${r[3]}${r[4] ? ` ${r[4]}` : ""}`.split(/\s+/);
      for (let n = words.length; n >= 1; n--) {
        const hours = words.slice(0, n).join(" ");
        const note = words.slice(n).join(" ");
        if ((!note || /^[A-Za-z]/.test(note)) && parseWindows(hours, true)) {
          r[3] = hours;
          r[4] = note || (undefined as unknown as string);
          break;
        }
      }
    }
    const to = r[2] ?? r[1];
    if (to < r[1]) return { list, error: `The end date comes before the start date: "${raw}".` };
    if (/^closed$/i.test(r[3])) list.push({ from: r[1], to, closed: true, windows: [], note: r[4]?.trim() });
    else {
      const ws = parseWindows(r[3], true);
      if (!ws && crossesMidnight(r[3])) return { list, error: `${MIDNIGHT_WORDS} ("${raw}")` };
      if (!ws) return { list, error: `These hours are not clear: "${raw}". Example: 2026-12-24 11:00-14:00, 19:30-22:00` };
      list.push({ from: r[1], to, closed: false, windows: ws, note: r[4]?.trim() });
    }
  }
  return { list, error: null };
}
export const formatDateOverrides = (list: DateOverride[]) =>
  list.map((o) => [o.from, o.to !== o.from ? `to ${o.to}` : "", o.closed ? "closed" : formatWindows(o.windows), o.note ?? ""].filter(Boolean).join(" ")).join("\n");

const copySchedule = (x: Schedule): Schedule => JSON.parse(JSON.stringify(x));

/** Put lines in a new named group: one schedule (the first line's) and one switch. A line can be in one group only. */
export function addGroup(data: HoursData, name: string, members: LineId[]): HoursData | { error: string } {
  const clean = [...new Set(members)].filter((m) => (LINE_IDS as readonly string[]).includes(m));
  if (clean.length < 2) return { error: "Choose at least two lines for a group." };
  const taken = clean.find((m) => data.groups.some((g) => g.members.includes(m)));
  if (taken) return { error: `${LINE_LABEL[taken]} is already in a group. Take it out of that group first.` };
  const first = data.lines[clean[0]];
  const id = `g${Date.now().toString(36)}`;
  return { ...data, groups: [...data.groups, { id, name: name.trim() || "Group", members: clean, schedule: copySchedule(first.schedule), on: first.on }] };
}

/** Take a line out of its group: it keeps the group's current hours and switch as its own. */
export function removeFromGroup(data: HoursData, groupId: string, member: LineId): HoursData {
  const g = data.groups.find((x) => x.id === groupId);
  if (!g || !g.members.includes(member)) return data;
  const lines = { ...data.lines, [member]: { schedule: copySchedule(g.schedule), on: g.on } };
  const groups = data.groups.map((x) => (x.id === groupId ? { ...x, members: x.members.filter((m) => m !== member) } : x)).filter((x) => x.members.length > 0);
  return { lines, groups };
}

/** Save a schedule and switch for a line (or, when the line is in a group, for the whole group). */
export function setSchedule(data: HoursData, target: { line?: LineId; group?: string }, schedule: Schedule, on: boolean): HoursData {
  if (target.group) return { ...data, groups: data.groups.map((g) => (g.id === target.group ? { ...g, schedule, on } : g)) };
  if (target.line) {
    const g = data.groups.find((x) => x.members.includes(target.line!));
    if (g) return setSchedule(data, { group: g.id }, schedule, on);
    return { ...data, lines: { ...data.lines, [target.line]: { schedule, on } } };
  }
  return data;
}
