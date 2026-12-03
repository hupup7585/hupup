import { requireOwner } from "@/lib/auth";
import CalendarSettingsForm from "../settings/CalendarSettingsForm";
import { CALENDAR_KEYS } from "../settings/calendar-keys";
import { getSettings } from "@/lib/settings";
import { localISO, parseOverrides } from "@/lib/jewish-calendar";
import { AHEAD_MONTHS, aheadDays, holidayRows } from "./data";
import { LINE_IDS, LINE_LABEL } from "@/lib/hours-schedule";
import HolidayTable from "./HolidayTable";

export const dynamic = "force-dynamic";

/** Owner: holidays and special days for the phone system (never shown on the public website). */
export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ months?: string }> }) {
  await requireOwner("/admin/holidays");
  const months = (await searchParams).months;
  const s = await getSettings();
  const today = localISO(new Date());
  // Books item 54: 12 months to start; 24 or 36 months on request
  const rows = holidayRows(today, aheadDays(months), s, [...parseOverrides(s.calendarOverrides).keys()]);
  const shown = (AHEAD_MONTHS as readonly number[]).includes(Number(months)) ? Number(months) : 12;
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Business Hours &amp; Holidays</h1>
      <p className="mb-5 text-muted">
        Every holiday for the next {shown} months, with the calendar&rsquo;s default. Choose Open or Closed, set hours, or add notes for any day; your entries
        override the calendar for the phone system (live person and hours). Booking by phone stays open 24/7. Only the website note under the hours (below) shows on the website. All times are Eastern time.
      </p>
      <p className="mb-3 text-sm"><a href="/admin/holidays/times" className="font-semibold text-navy underline">Shabbos and Yom Tov Times</a> (the next 12 weeks, to compare with your luach)</p>
      <nav className="mb-3 flex flex-wrap items-center gap-2 text-sm" data-holidays-ahead>
        <span className="font-semibold">Show Ahead:</span>
        {AHEAD_MONTHS.map((m) => (
          <a key={m} href={`/admin/holidays?months=${m}`} className={m === shown ? "font-bold underline" : "underline"} aria-current={m === shown ? "page" : undefined}>
            {m} Months
          </a>
        ))}
      </nav>
      <HolidayTable initial={rows} lines={LINE_IDS.map((id) => ({ id, label: LINE_LABEL[id] }))} />
      <section className="card mt-6 p-5" id="calendar">
        <h2 className="mb-3 text-lg font-extrabold">Jewish Calendar: Open and Closed Days</h2>
        <CalendarSettingsForm initial={Object.fromEntries(CALENDAR_KEYS.map((k) => [k, String(s[k])]))} hideCloseAreas={(s as unknown as Record<string, unknown>).closeAreasField === "hide"} />
      </section>
    </div>
  );
}
