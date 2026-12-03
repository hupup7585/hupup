"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { calendarFor, type CalendarDay } from "./actions";
import { dualParts } from "@/lib/dual-date";
import { DAY_YI, yiddishDay } from "@/lib/yiddish-day";
import { dayHolidayNames, dayHolidays } from "@/lib/hup-calendar/day-names";
import { PAST_DAY_CLASS, WEEKS_SHOWN, monthsTitle, pickerStart, shiftMonthWeeks, shiftWeeks, weekDays, weekStart } from "@/lib/week-rows";

/**
 * New booking: month calendar (Abraham, Nov 17, 2026). Week rows Sunday to Saturday, one box per day with the English
 * date, the Hebrew date, the Yiddish day name and the day's name or "Closes early"; the week's parsha once above each
 * row. Closed days and past days can't be chosen.
 * Week rows (Abraham, Nov 28, 2026, 7:43 PM): the top row is this week (Sunday to Shabbes, Eastern time), then the
 * next weeks below it, 5 weeks; the arrows move one week at a time, the double arrows a month, and "This week" comes
 * back. Past days (7:44 PM): dark grey with white text, so it is clear the day is over.
 */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The first Sunday on or before the 1st of the month (YYYY-MM-DD). */
export function gridStart(month: string): string {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}


/** "פרשת וישב" for the week (from the Saturday's Yiddish day line), or "". */
export function weekParsha(saturday: string): string {
  const t = yiddishDay(saturday);
  const i = t.indexOf("פרשת");
  return i >= 0 ? t.slice(i) : "";
}

/** The Hebrew months the rows cover: "חשון – כסלו". */
function hebrewMonths(days: CalendarDay[]): string {
  const names: string[] = [];
  for (const d of days) {
    const m = dualParts(d.date, "short").he.split(" ").slice(1).join(" ");
    if (m && !names.includes(m)) names.push(m);
  }
  return names.join(" – ");
}

/** Decided item A17 alternatives (both Off): `monthView` shows whole months (the arrows move a month); `pastOk` lets the
 *  Owner pick a past day (the switch in All Settings; the booking is logged). */
export default function MonthCalendar({ today, value, onPick, initialDays, monthView = false, pastOk = false }: { today: string; value: string; onPick: (iso: string) => void; initialDays?: CalendarDay[]; monthView?: boolean; pastOk?: boolean }) {
  const firstStart = monthView ? gridStart((value || today).slice(0, 7)) : pickerStart(today, value);
  const weeksShown = monthView ? 6 : WEEKS_SHOWN;
  const thisWeek = weekStart(today);
  const [start, setStart] = useState(firstStart);
  const [days, setDays] = useState<CalendarDay[]>(initialDays ?? []);
  // Search a date (Abraham, Nov 17, 2026): its week comes to the top and the day is marked
  const [found, setFound] = useState("");
  function goTo(iso: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    setFound(iso);
    setStart(monthView ? gridStart(iso.slice(0, 7)) : iso < today && !pastOk ? thisWeek : weekStart(iso));
  }
  // Never before this week: past days can't be booked
  const move = (to: string) => setStart(to < thisWeek && !pastOk && !monthView ? thisWeek : to);
  // month view: the month on show (the middle of the grid) and one month back or on
  const shownMonth = shiftMonth(start.slice(0, 7), start.slice(8) === "01" ? 0 : 1);
  const byMonth = (n: number) => {
    const to = gridStart(shiftMonth(shownMonth, n));
    if (n < 0 && !pastOk && to < gridStart(today.slice(0, 7))) return;
    setStart(to);
  };

  useEffect(() => {
    if (initialDays && start === firstStart && days === initialDays) return;
    let live = true;
    calendarFor(start, weeksShown * 7).then((d) => live && setDays(d));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const weeks: CalendarDay[][] = [];
  for (let i = 0; i + 7 <= days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const shown = weekDays(start);

  return (
    <div className="mb-3" data-month-calendar>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex gap-1">
          <button type="button" className="btn-ghost !px-2" disabled={monthView ? !pastOk && gridStart(shownMonth) <= gridStart(today.slice(0, 7)) : start <= thisWeek && !pastOk} onClick={() => (monthView ? byMonth(-1) : move(shiftMonthWeeks(start, -1)))} aria-label="Previous month" title="Previous month" data-prev-month>
            <ChevronsLeft className="h-5 w-5" />
          </button>
          <button type="button" className="btn-ghost !px-2" disabled={start <= thisWeek && !pastOk} onClick={() => move(shiftWeeks(start, -1))} aria-label="Previous week" title="Previous week" data-prev-week>
            <ChevronLeft className="h-5 w-5" />
          </button>
        </div>
        <div className="text-center">
          <div className="text-base font-bold text-navy" data-month-title>{monthView ? new Date(`${shownMonth}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" }) : monthsTitle(shown)}</div>
          <bdi dir="rtl" lang="yi" className="block text-sm font-semibold text-muted" data-hebrew-months>
            {hebrewMonths(days)}
          </bdi>
        </div>
        <div className="flex gap-1">
          <button type="button" className="btn-ghost !px-2" onClick={() => move(shiftWeeks(start, 1))} aria-label="Next week" title="Next week" data-next-week>
            <ChevronRight className="h-5 w-5" />
          </button>
          <button type="button" className="btn-ghost !px-2" onClick={() => (monthView ? byMonth(1) : move(shiftMonthWeeks(start, 1)))} aria-label="Next month" title="Next month" data-next-month>
            <ChevronsRight className="h-5 w-5" />
          </button>
        </div>
      </div>
      <p className="mb-2 text-center text-xs text-muted" data-week-rows-help>
        The top row is this week, then the next weeks. ‹ › move one week, « » move a month.{" "}
        {start !== thisWeek && (
          <button type="button" className="font-semibold text-navy underline" onClick={() => setStart(thisWeek)} data-this-week>
            This Week
          </button>
        )}
      </p>
      <label className="mb-2 flex flex-wrap items-center justify-center gap-2 text-sm" data-date-search>
        <span className="font-semibold text-muted">Search a Date</span>
        <input type="date" className="input !w-auto !py-1.5" value={found} onChange={(e) => goTo(e.target.value)} aria-label="Search a date" />
        {found && (
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => { setFound(""); setStart(firstStart); }}>
            Clear
          </button>
        )}
      </label>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-muted">
        {WEEKDAYS.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0].date} data-week>
          <bdi dir="rtl" lang="yi" className="mt-1.5 block text-right text-xs font-semibold text-muted" data-week-parsha>
            {weekParsha(week[6].date)}
          </bdi>
          <div className="mt-0.5 grid grid-cols-7 gap-1">
            {week.map((d) => {
              const past = d.date < today;
              const isToday = d.date === today;
              // Mutze Shabbes by staff (Nov 26, 2026): a Saturday can be booked for Saturday night
              const off = (d.closed && !d.mutze) || (past && !pastOk);
              // Closed days get their own color and a "Closed" tag; past days stay grey
              const chosen = d.date === value;
              // Abraham, Nov 26, 2026: a Saturday that staff can book looks like a normal day (Mutze Shabbes shows only
              // in the panel below once it is clicked)
              const label = d.mutze ? "" : d.closed ? d.reason : d.closesAtLabel ? "Closes early" : d.names[0] ?? "";
              const he = dualParts(d.date, "short").he;
              // Every Yom Tov / holiday name in English, with the day of Chanukah (Abraham, Nov 17, 2026)
              const holidays = dayHolidayNames(d.date);
              const isFound = d.date === found;
              return (
                <button
                  key={d.date}
                  type="button"
                  disabled={off}
                  onClick={() => onPick(d.date)}
                  title={[d.hebrew, ...holidays, d.closed ? `Closed: ${d.reason}` : d.names.join(", ")].filter(Boolean).join(" · ")}
                  data-day={d.date}
                  data-found={isFound || undefined}
                  data-closed={d.closed || undefined}
                  data-holiday-week={d.holidayWeek || undefined}
                  data-past={past || undefined}
                  data-today={isToday || undefined}
                  aria-current={isToday ? "date" : undefined}
                  className={`min-h-[4.25rem] min-w-0 whitespace-normal break-words rounded-lg border p-1 text-left text-[11px] leading-tight [hyphens:none] sm:p-1.5 sm:text-[11px] lg:text-xs ${
                    chosen
                      ? "border-navy bg-navy text-white"
                      : d.mutze && !past
                        ? d.holidayWeek
                          ? "border-[#CFE6FB] bg-[#EEF7FF] hover:border-navy"
                          : "border-line bg-white hover:border-navy"
                        : d.closed && !past
                        ? "cursor-not-allowed border-[#f5c2bd] bg-[#ffe6e4] text-[#b3261e]" // closed: its own light red color (Abraham)
                        : past
                          ? `cursor-not-allowed ${PAST_DAY_CLASS}` // over: dark grey (Abraham, Nov 28, 2026, 7:46 PM)
                          : d.holidayWeek
                            ? "border-[#CFE6FB] bg-[#EEF7FF] hover:border-navy" // Chanukah and Chol Hamoed: a very light blue (Abraham, Nov 24, 2026)
                            : "border-line bg-white hover:border-navy"
                  } ${isToday && !chosen ? "ring-2 ring-navy" : ""} ${isFound ? "ring-2 ring-[#FFD84D] ring-offset-1" : ""}`}
                >
                  {/* Day number with "Closed" next to it (Abraham, Nov 17, 2026: no crossed-out days) */}
                  <span className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-sm font-bold">{Number(d.date.slice(8))}</span>
                    {isToday && (
                      <span className="text-[10px] font-black leading-none" data-today-tag>
                        Today
                      </span>
                    )}
                    {!d.mutze && d.closed && (
                      <span className="text-[10px] font-black leading-none sm:text-[11px]" data-closed-tag>
                        Closed
                      </span>
                    )}
                  </span>
                  {/* Hebrew date: the full date on wider screens, the day only on a phone (the months are in the heading) */}
                  <bdi dir="rtl" lang="yi" className="block" data-hebrew-day>
                    <span className="sm:hidden">{he.split(" ")[0]}</span>
                    <span className="hidden sm:inline">{he}</span>
                  </bdi>
                  <bdi dir="rtl" lang="yi" className="hidden opacity-80 sm:block" data-yiddish-day>
                    {DAY_YI[new Date(`${d.date}T12:00:00Z`).getUTCDay()]}
                  </bdi>
                  {!d.closed && d.closesAtLabel ? (
                    <span className="block text-[9px] tracking-tight sm:text-[11px] sm:tracking-normal lg:text-xs">Closes early</span>
                  ) : (
                    <span className="block text-[9px] tracking-tight sm:text-[11px] sm:tracking-normal lg:text-xs">{label}</span>
                  )}
                  {holidays.length > 0 && (
                    <>
                      {/* Wider screens: the full names. A phone box is too narrow: a short mark, full names listed below the calendar */}
                      <span className={`mt-0.5 hidden text-[11px] font-semibold leading-tight sm:block ${chosen ? "text-white" : "text-[#6B3FA0]"}`} data-holiday-en>
                        {holidays.join(" · ")}
                      </span>
                      <span className={`mt-0.5 block text-[11px] font-bold leading-none sm:hidden ${chosen ? "text-white" : "text-[#6B3FA0]"}`} aria-hidden data-holiday-mark>
                        ●
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {/* Phone: this month's Yom Tov and holiday names in full */}
      {(() => {
        const list = days.map((d) => ({ date: d.date, names: dayHolidays(d.date) })).filter((d) => d.names.length);
        if (!list.length) return null;
        return (
          <ul className="mt-2 space-y-0.5 rounded-lg bg-bg p-2 text-xs sm:hidden" data-holiday-list>
            {list.map((d) => (
              <li key={d.date}>
                <b>{new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}:</b>{" "}
                {d.names.map((n, i) => (
                  <span key={n.en} className="font-semibold text-[#6B3FA0]">
                    {i > 0 && " · "}
                    <bdi dir="rtl" lang="he">{n.he}</bdi> ({n.en})
                  </span>
                ))}
              </li>
            ))}
          </ul>
        );
      })()}
      {weeks.some((w) => w.some((d) => d.holidayWeek)) && (
        <p className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-muted" data-holiday-legend>
          <i className="inline-block h-3 w-3 rounded border border-[#CFE6FB] bg-[#EEF7FF]" aria-hidden /> Chanukah and Chol Hamoed
        </p>
      )}
    </div>
  );
}

