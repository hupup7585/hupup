import { eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { loadPromptOverrides, promptText } from "@/lib/ivr/prompts";
import { getSettings } from "@/lib/settings";
import { LINE_IDS, LINE_LABEL, effectiveLine, formatDateOverrides, formatWindows, loadHours, OPERATOR_FRIDAY_SEASON, recordedHoursWarnings, scheduleWords, seasonAt, timeWords, type Schedule } from "@/lib/hours-schedule";
import { addGroupAction, removeFromGroupAction, saveAlwaysClosedAction, saveScheduleAction, undoAlwaysClosedAction } from "./actions";
import Segmented from "@/components/Segmented";
import { Lock } from "lucide-react";

export const metadata = { title: "Hours | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Mutze Shabbos"];

/**
 * Hours (Abraham, Nov 25, 2026, 4:54 and 4:56 PM), Owner only: every ringing line's hours and the website / office hours in
 * one place. Saving takes effect right away for calls, key 7 and the website; no code change, no deploy.
 */
export default async function HoursPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  await requireOwner("/admin/hours");
  const sp = await searchParams;
  const settings = await getSettings();
  const data = loadHours(settings);
  // The hours line's approved text and the words its chosen recording was made for (Nov 26, 2026)
  const prompts = await loadPromptOverrides();
  const recId = prompts.book_r3c?.recordingId;
  const rec = recId ? (await db.select({ wording: schema.promptRecordings.wording }).from(schema.promptRecordings).where(eq(schema.promptRecordings.id, recId)))[0] : undefined;
  const warnings = recordedHoursWarnings(data, { text: promptText(prompts, "book_r3c"), recordingWording: rec?.wording ?? null });
  const ungrouped = LINE_IDS.filter((id) => !data.groups.some((g) => g.members.includes(id)));
  return (
    <div className="w-full" data-hours-page>
      <h1 className="text-2xl font-black sm:text-3xl">Hours</h1>
      <p className="mb-4 mt-1 text-muted">
        When each phone line rings, and the hours on the website and main menu key 7. Type hours like 11:00-14:00, 19:30-22:00 (two windows), or Closed. Friday may end at Chatzos (11:00-Chatzos), worked out every week for Monroe, NY.
        Shabbos, Yom Tov, Purim and Tisha B&rsquo;Av are always closed, and a day you close on Business hours &amp; holidays closes every line. Outside its hours a line goes to its after-hours message and voicemail.
      </p>
      {sp.ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]" role="status" data-hours-saved>Saved, live now.</p>}
      {sp.err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}
      {warnings.map((w) => (
        <p key={w} className="mb-4 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-3 font-bold text-[#C83A2F]" data-hours-warning>{w}</p>
      ))}

      <AlwaysClosed purim={settings.closePurim === "yes"} tishaBav={settings.closeTishaBav === "yes"} mutze={settings.closeMutzeShabbos === "yes"} eve={String(settings.holidayEveBefore ?? "")} eveHours={String(settings.holidayEveHours ?? "")} />

      {data.groups.map((g) => (
        <section key={g.id} className="card mb-5 p-5" data-hours-group={g.id}>
          <h2 className="text-xl font-black">Group: {g.name}</h2>
          <p className="mb-2 text-sm text-muted">One schedule and one on/off switch for every line in this group.</p>
          <ul className="mb-3 grid gap-1 text-sm">
            {g.members.map((m) => (
              <li key={m} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{LINE_LABEL[m]}</span>
                <form action={removeFromGroupAction}>
                  <input type="hidden" name="group" value={g.id} />
                  <input type="hidden" name="member" value={m} />
                  <button className="text-xs font-bold text-[#C83A2F] underline">Take Out of the Group (Keeps These Hours)</button>
                </form>
              </li>
            ))}
          </ul>
          <ScheduleForm schedule={g.schedule} on={g.on} group={g.id} seasonAllowed />
        </section>
      ))}

      {ungrouped.map((id) => {
        const e = effectiveLine(data, id);
        return (
          <section key={id} className="card mb-5 p-5" data-hours-line={id}>
            <h2 className="text-xl font-black">{LINE_LABEL[id]}</h2>
            <p className="mb-3 text-sm text-muted">Now: {scheduleWords(e.schedule) || "Closed every day"}.</p>
            <ScheduleForm schedule={e.schedule} on={e.on} line={id} seasonAllowed />
          </section>
        );
      })}

      <section className="card mb-5 p-5" data-hours-new-group>
        <h2 className="text-xl font-black">Make a Group</h2>
        <p className="mb-3 text-sm text-muted">Lines in a group share one schedule and one on/off switch: change it once and every line in the group follows. A line can be in one group only. The group starts with the first chosen line&rsquo;s hours.</p>
        <form action={addGroupAction} className="grid gap-3">
          <label className="block max-w-md">
            <span className="label">Group Name</span>
            <input name="name" className="input" placeholder="e.g. Rental help" required />
          </label>
          <fieldset className="grid gap-1 sm:grid-cols-2">
            {ungrouped.map((id) => (
              <label key={id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="members" value={id} className="mt-1" /> {LINE_LABEL[id]}
              </label>
            ))}
          </fieldset>
          <button className="btn-dark w-fit">Make the Group</button>
        </form>
      </section>
    </div>
  );
}

/** Books item 53 (Abraham, Dec 2, 2026): always-closed days. Shabbos and Yom Tov locked and shown; the rest are switches. */
const EVE_CHOICES = [
  ["", "As today", "The normal evening hours; closed from midnight, when the day starts by the clock."],
  ["closedAtSunset", "Closed from sunset", "Every line closes at sunset of the evening before."],
  ["ownHours", "Own hours", "From sunset, the hours below for that evening (or closed)."],
] as const;

function AlwaysClosed({ purim, tishaBav, mutze, eve, eveHours }: { purim: boolean; tishaBav: boolean; mutze: boolean; eve: string; eveHours: string }) {
  const locked = (name: string) => (
    <li className="flex items-center gap-2 text-sm" data-locked-day={name}>
      <Lock aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="font-semibold">{name}</span>
      <span className="text-muted">Always closed, every line. Locked: the business is never open on {name}.</span>
    </li>
  );
  const sw = (name: string, label: string, on: boolean, help: string) => (
    <div className="grid gap-1" data-always-closed={name}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Segmented name={name} defaultOn={on} ariaLabel={label} /> {label}
      </div>
      <span className="text-xs text-muted">{help}</span>
    </div>
  );
  return (
    <section className="card mb-5 p-5" data-always-closed-days>
      <h2 className="text-xl font-black">Always-Closed Days</h2>
      <p className="mb-3 text-sm text-muted">Days that close every phone line, whatever each line&rsquo;s hours say.</p>
      <ul className="mb-4 grid gap-1">
        {locked("Shabbos")}
        {locked("Yom Tov")}
      </ul>
      <form action={saveAlwaysClosedAction} className="grid gap-3">
        {sw("closePurim", "Closed on Purim", purim, "On: every line is closed on Purim (bookings too). You can still open one Purim on Business hours & holidays. Same switch as on Business hours & holidays.")}
        {sw("closeTishaBav", "Closed on Tisha B'Av", tishaBav, "On: every line is closed on Tisha B'Av (bookings too). You can still open one Tisha B'Av on Business hours & holidays. Same switch as on Business hours & holidays.")}
        <fieldset className="grid gap-1" data-holiday-eve>
          <legend className="text-sm font-semibold">The Evening Before Purim or Tisha B&rsquo;Av (When Closed)</legend>
          {EVE_CHOICES.map(([v, label, note], i) => (
            <label key={v} className="flex items-start gap-2 text-sm" data-holiday-eve-choice={v || "today"}>
              <input type="radio" name="holidayEveBefore" value={v} defaultChecked={eve === v} />
              <span>
                {label}
                {i === 0 && <span className="ml-1 text-xs font-bold text-muted">(Default)</span>}
                {eve === v && <span className="ml-1 text-xs font-bold text-[#13895C]">(On Now)</span>}
                <span className="block text-xs text-muted">{note}</span>
              </span>
            </label>
          ))}
          <label className="mt-1 block text-sm">
            <span className="font-semibold">Own Hours for That Evening</span>
            <textarea name="holidayEveHours" rows={2} defaultValue={eveHours} className="input" placeholder={"Purim: 19:00-21:00\nTisha B'Av: closed"} data-holiday-eve-hours />
            <span className="text-xs text-muted">One per line. Used only with Own hours.</span>
          </label>
        </fieldset>
        {sw("closeMutzeShabbos", "Closed on Mutze Shabbos", mutze, "On: every line is closed on Mutze Shabbos and on the evening after a Yom Tov ends. Off: each line follows its own Mutze Shabbos hours below.")}
        <button className="btn-dark w-fit">Save Always-Closed Days</button>
      </form>
      <form action={undoAlwaysClosedAction} className="mt-3">
        <button className="text-sm font-bold underline" data-undo-always-closed>Undo the Last Change</button>
      </form>
    </section>
  );
}

function ScheduleForm({ schedule, on, line, group, seasonAllowed = true }: { schedule: Schedule; on: boolean; line?: string; group?: string; seasonAllowed?: boolean }) {
  return (
    <form action={saveScheduleAction} className="grid gap-4">
      {line && <input type="hidden" name="line" value={line} />}
      {group && <input type="hidden" name="group" value={group} />}
      {line !== "office" && (
        <div className="flex items-center gap-2 font-semibold">
          <Segmented name="on" defaultOn={on} ariaLabel="On: rings during these hours" /> On: rings during these hours (off: never rings, callers go to the after-hours message and voicemail)
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {DAYS.map((d, i) => (
          <label key={d} className="block">
            <span className="label">{d}</span>
            <input name={`day${i}`} defaultValue={formatWindows(schedule.days[String(i) as "0"].windows)} className="input" />
          </label>
        ))}
      </div>
      {seasonAllowed && <FridaySeasonFields schedule={schedule} />}
      <div className="flex items-center gap-2 text-sm font-semibold" data-shushan-purim>
        <Segmented name="closedShushanPurim" defaultOn={Boolean(schedule.closedShushanPurim)} ariaLabel="Closed on Shushan Purim" /> Closed on Shushan Purim (every year, 15 Adar; in a leap year 15 Adar II)
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["chanukah", "cholHamoed"] as const).map((k) => (
          <fieldset key={k} className="rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{k === "chanukah" ? "Chanukah (Sunday to Thursday)" : "Chol Hamoed (Sunday to Thursday)"}</legend>
            <div className="mb-2 flex items-center gap-2 text-sm">
              <Segmented name={`${k}Same`} defaultOn={schedule[k].same} ariaLabel="Same as the weekday" /> Same as the weekday
            </div>
            <input name={k} defaultValue={schedule[k].same ? "" : formatWindows(schedule[k].windows)} className="input" placeholder="Own hours, e.g. 09:00-22:30" />
          </fieldset>
        ))}
      </div>
      <label className="block">
        <span className="label">Dates with Their Own Hours, One per Line (a Day Off, a Busy Week)</span>
        <textarea name="overrides" rows={3} defaultValue={formatDateOverrides(schedule.overrides)} className="input font-mono text-sm" placeholder={"2026-12-24 closed Day off\n2026-12-28 to 2026-12-30 09:00-22:00 Busy week"} />
        <span className="mt-1 block text-xs text-muted">A date or a range (2026-12-28 to 2026-12-30), then Closed or the hours, then an optional note. These win over the weekly hours.</span>
      </label>
      <button className="btn-dark w-fit">Save</button>
    </form>
  );
}

/**
 * Friday closing by season (Abraham, Nov 26, 2026: the Operator first; 14:04, every department): a tick to use it,
 * the winter and summer times, the one in effect today, and the plain-English explanation. Every line, the website and
 * office hours too (Nov 26, 2026): the website shows the closing time in effect that day, never new words.
 */
function FridaySeasonFields({ schedule }: { schedule: Schedule }) {
  const fs = schedule.fridaySeason ?? OPERATOR_FRIDAY_SEASON;
  const now = seasonAt(new Date());
  return (
    <fieldset className="rounded-xl border border-line p-3" data-friday-season>
      <legend className="px-1 text-sm font-semibold">Friday Closing by Season</legend>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Segmented name="season" defaultOn={Boolean(schedule.fridaySeason)} value="1" ariaLabel="Close on Friday at a set time by season (instead of Chatzos)" /> Close on Friday at a set time by season (instead of Chatzos)
      </div>
      <div className="mb-3 space-y-1 text-xs text-muted" data-season-help>
        <p><b>What it does:</b> this line stops ringing on Friday at the winter time from the first Sunday of November, and at the summer time from the second Sunday of March. The clock change decides the season by itself every year.</p>
        <p><b>How to use it:</b> tick the box, set both times, and write Friday as the opening time then Season closing, for example 09:30-Season closing.</p>
        <p><b>If you change it:</b> the next call on a Friday follows the new time. It never rings past candle lighting. Untick it to go back to closing at Chatzos (then write Friday as 09:30-Chatzos).</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["winter", "summer"] as const).map((k) => (
          <label key={k} className="block">
            <span className="label">
              {k === "winter" ? "Winter Closing" : "Summer Closing"}
              {now === k && <b className="ml-2 rounded-full bg-mint/20 px-2 py-0.5 text-xs text-[#13895C]" data-season-now={k}>In effect today</b>}
            </span>
            <input name={`${k}Close`} defaultValue={fs[k]} className="input" />
            <span className="mt-1 block text-xs text-muted">
              {k === "winter" ? "From the first Sunday of November (standard time)." : "From the second Sunday of March (daylight saving time)."} Now: {timeWords(fs[k])}.
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
