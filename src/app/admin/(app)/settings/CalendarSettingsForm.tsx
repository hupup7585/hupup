"use client";

import { useEffect, useState, useTransition } from "react";
import { saveCalendarSettingsAction, undoCalendarSettingsAction } from "./calendar-actions";
import { changedCalendarValues, refreshCalendarForm } from "./calendar-keys";
import Segmented from "@/components/Segmented";

const TOGGLES: [string, string][] = [
  ["closePurim", "Purim"],
  ["closeTishaBav", "Tisha B'Av"],
  ["closeMinorFasts", "Minor fasts (Tzom Gedaliah, 10 Teves, Taanis Esther, 17 Tammuz)"],
  ["closeLagBaomer", "Lag Ba'Omer"],
  ["closeCholHamoed", "Chol Hamoed"],
  ["closeChanukah", "Chanukkah"],
];

export default function CalendarSettingsForm({ initial, hideCloseAreas = false }: { initial: Record<string, string>; hideCloseAreas?: boolean }) {
  const [v, setV] = useState(initial);
  // Deep check Nov 29 14:58 V5: what the form was loaded with; only fields changed since then are saved, and fields
  // not edited here follow the page's fresh values (the holidays table on the same page saves calendarOverrides)
  const [base, setBase] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: string, val: string) => setV({ ...v, [k]: val });
  const initialKey = JSON.stringify(initial);
  useEffect(() => {
    setV((cur) => refreshCalendarForm(base, cur, initial));
    setBase(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const sent = { ...v };
          const r = await saveCalendarSettingsAction(changedCalendarValues(base, sent));
          setMsg(r);
          if (r.ok) setBase((b) => ({ ...b, ...sent }));
        });
      }}
    >
      <p className="text-sm text-muted">Always closed: every Shabbos and every Yom Tov day (two-day Yom Tov). Zmanim for the location below (Monroe / Kiryas Joel to start).</p>
      <div className="flex items-center gap-2 font-semibold">
        <Segmented on={v.calendarEnabled === "yes"} onChange={(x) => set("calendarEnabled", x ? "yes" : "no")} ariaLabel="Use the Jewish calendar for open and closed days" /> Use the Jewish calendar for open and closed days
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Erev Shabbos Closes At</span>
          <select className="input" value={v.erevShabbosClose} onChange={(e) => set("erevShabbosClose", e.target.value)}>
            <option value="chatzos">Chatzos (Halachic Midday)</option>
            <option value="candles">Candle Lighting</option>
          </select>
        </label>
        <label className="block">
          <span className="label">Erev Yom Tov Closes At</span>
          <select className="input" value={v.erevYomTovClose} onChange={(e) => set("erevYomTovClose", e.target.value)}>
            <option value="chatzos">Chatzos (Halachic Midday)</option>
            <option value="candles">Candle Lighting</option>
          </select>
        </label>
        <label className="block">
          <span className="label">Candle Lighting (Minutes Before Shkiah)</span>
          <input className="input" inputMode="numeric" value={v.candleLightingMinutes} onChange={(e) => set("candleLightingMinutes", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">Whole minutes from 10 to 60 (15 to start). Used for every candle lighting close; there is no other candle lighting number.</span>
        </label>
        {/* Books item 55 (Abraham, Dec 2, 2026): one location for every zmanim time */}
        <label className="block">
          <span className="label">Zmanim Location: Latitude</span>
          <input className="input" inputMode="decimal" value={v.calendarLatitude} onChange={(e) => set("calendarLatitude", e.target.value)} data-zmanim-latitude />
          <span className="mt-1 block text-xs text-muted">Monroe / Kiryas Joel is 41.3407. Every zmanim time (closing, reopening, Mutze Shabbos delivery, Hebrew dates) uses this one place. Must stay in Orange County, New York.</span>
        </label>
        <label className="block">
          <span className="label">Zmanim Location: Longitude</span>
          <input className="input" inputMode="decimal" value={v.calendarLongitude} onChange={(e) => set("calendarLongitude", e.target.value)} data-zmanim-longitude />
          <span className="mt-1 block text-xs text-muted">Monroe / Kiryas Joel is -74.1679 (west is a minus number).</span>
        </label>
        <label className="block">
          <span className="label">Same-Day Bookings Until (Regular Days)</span>
          <input className="input" value={v.sameDayCutoff} onChange={(e) => set("sameDayCutoff", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">A time like 15:30 (3:30 PM). After it, today is not offered on the phone.</span>
        </label>
        <label className="block">
          <span className="label">Same-Day Bookings Until (Friday and Erev Yom Tov)</span>
          <input className="input" value={v.sameDayCutoffErev} onChange={(e) => set("sameDayCutoffErev", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">&ldquo;chatzos&rdquo; (halachic midday) or a time like 11:30.</span>
        </label>
        <label className="block">
          <span className="label">Same-Day Delivery Time Close by (Hours)</span>
          <input className="input" value={v.sameDayHoursClose} onChange={(e) => set("sameDayHoursClose", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">From-to, like 2.5-3.5. Since Nov 27, 2026 both approved same-day notice versions say this time and the surrounding-area time to every caller; a change marks those two recordings for a new recording.</span>
        </label>
        <label className="block">
          <span className="label">Same-Day Delivery Time, Surrounding Areas (Hours)</span>
          <input className="input" value={v.sameDayHoursFar} onChange={(e) => set("sameDayHoursFar", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">From-to, like 3.5-4.5. Since Nov 27, 2026 both approved same-day notice versions say this time and the close-by time to every caller; a change marks those two recordings for a new recording.</span>
        </label>
        {/* deep check AD-07: kept and labelled "Not used now" (default), or hidden by the Owner's choice; never deleted */}
        {!hideCloseAreas && <label className="block sm:col-span-2" data-close-areas>
          <span className="label">Close-by Areas for the Same-Day Notice</span>
          <textarea className="input" rows={2} value={v.sameDayCloseAreas} onChange={(e) => set("sameDayCloseAreas", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">One delivery map area name per line. Empty = only the Kiryas Joel zone is close by. Not used now: since Nov 27, 2026 the same-day notice is one of the two approved versions by customer service hours, the same for every area.</span>
        </label>}
        <label className="block">
          <span className="label">Payments and Promo Texts Stop (Minutes Before Candle Lighting)</span>
          <input className="input" inputMode="numeric" value={v.phoneCutoffMinutes} onChange={(e) => set("phoneCutoffMinutes", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">From this time payment links and card payments by phone are closed and promo texts stop. Phone bookings now close by the closing line in Phone Timing (minutes before shkiah).</span>
        </label>
        {/* "Saved Cart After Shabbos / Yom Tov" is hidden (Dec 2, 2026): the phone's closing line keeps a caller's items
            until its own end time now, so the saved setting is no longer read. The value stays saved. */}
        <label className="block">
          <span className="label">Reopen After Shabbos / Yom Tov</span>
          <input className="input" value={v.reopenAfter} onChange={(e) => set("reopenAfter", e.target.value)} />
          <span className="mt-1 block text-xs text-muted">&ldquo;tzeis&rdquo; (nightfall, 8.5°) or a number of minutes after shkiah, e.g. 72.</span>
        </label>
        <label className="block">
          <span className="label">Extra Minutes After Reopening</span>
          <input className="input" inputMode="numeric" value={v.reopenExtraMinutes} onChange={(e) => set("reopenExtraMinutes", e.target.value)} data-reopen-extra />
          <span className="mt-1 block text-xs text-muted">The phone and bookings open this many minutes after the reopen time (2 to start, 0 to 30). Closing before Shabbos and Yom Tov stays locked.</span>
        </label>
      </div>
      <fieldset>
        <legend className="label">Closed on these days?</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {TOGGLES.map(([k, label]) => (
            <div key={k} className="flex items-center gap-2 text-sm">
              <Segmented on={v[k] === "yes"} onChange={(x) => set(k, x ? "yes" : "no")} ariaLabel={label} /> {label}
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="label">Office hours (walk-ins and live calls; Eastern time, 24-hour). Phone booking stays open 24/7.</legend>
        {(
          [
            ["hoursMonThu", "Monday to Thursday", "10:30-19:00"],
            ["hoursFridayOpen", "Friday opens (closes at the Erev Shabbos time)", "10:30"],
            ["hoursSunday", "Sunday", "11:30-19:00"],
            ["hoursCholHamoed", "Chol Hamoed", "10:30-22:30"],
            ["hoursChanukah", "Chanukkah (Friday of Chanukkah still closes at chatzos)", "10:30-22:30"],
            ["hoursMotzeiOpen", "Mutze Shabbos opens (\"tzeis+120\" = 2 hours after Shabbos ends)", "tzeis+120"],
            ["hoursMotzeiCloseWinter", "Mutze Shabbos closes (winter)", "23:00"],
            ["hoursMotzeiCloseSummer", "Mutze Shabbos closes (summer, 00:00 = midnight)", "00:00"],
          ] as const
        ).map(([k, label, ph]) => (
          <label key={k} className="block">
            <span className="label">{label}</span>
            <input className="input" placeholder={ph} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
          </label>
        ))}
        <label className="block">
          <span className="label">Mutze Shabbos Summer Hours Apply</span>
          <select className="input" value={v.hoursMotzeiSeason} onChange={(e) => set("hoursMotzeiSeason", e.target.value)}>
            <option value="dst">While Daylight Saving Time Is in Effect</option>
            <option value="summer">Always (Summer Hours)</option>
            <option value="winter">Never (Winter Hours)</option>
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Website Note Under the Hours</span>
          <input className="input" value={v.hoursWebsiteNote ?? ""} onChange={(e) => set("hoursWebsiteNote", e.target.value)} />
        </label>
      </fieldset>
      <label className="block">
        <span className="label">Owner Overrides (One per Line)</span>
        <textarea className="input font-mono text-sm" rows={4} placeholder={"2027-01-01 closed Family simcha\n2027-04-25 open"} value={v.calendarOverrides} onChange={(e) => set("calendarOverrides", e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={pending}>Save Calendar Settings</button>
        <button
          type="button"
          className="text-sm font-bold underline"
          disabled={pending}
          data-undo-calendar
          onClick={() =>
            start(async () => {
              const r = await undoCalendarSettingsAction();
              setMsg(r);
              if (r.ok) location.reload();
            })
          }
        >
          Undo the Last Change
        </button>
      </div>
      {msg && <p className={`text-sm font-semibold ${msg.ok ? "text-navy" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </form>
  );
}
