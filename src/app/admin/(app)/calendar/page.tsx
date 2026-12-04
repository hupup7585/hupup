import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import StaffGreeting from "@/components/StaffGreeting";
import DateRangeHeading from "@/components/DateRangeHeading";
import MyTasksCard from "@/components/MyTasksCard";
import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { applyLaserPools, copyUsage, getUsage, freeOnDay, bookableQty, laserPoolInfo } from "@/lib/availability";
import { runsForDay, staffHoldsForDay } from "@/lib/admin-queries";
import { holdUntilLabel } from "@/lib/staff-hold";
import { addDays, dayOfMonth, daysBetween, isValidISO, todayISO, weekdayShort } from "@/lib/dates";

/** The Sunday that starts this date's week (weeks run Sunday to Shabbes). */
const sundayOf = (iso: string) => addDays(iso, -new Date(`${iso}T12:00:00Z`).getUTCDay());
import { formatPhone } from "@/lib/phone";
import { orderNumber } from "@/lib/orders";
import { StatusBadge } from "@/components/StatusBadge";
import DualDate, { HebrewDay } from "@/components/DualDate";
import { dualDate } from "@/lib/dual-date";
import { rentalTimes } from "@/lib/rental-days";
import { dayHolidays } from "@/lib/hup-calendar/day-names";
import { orderPath } from "@/lib/order-path";
import { PAST_DAY_CLASS, monthsTitle, shiftMonthWeeks, shiftWeeks, weekStart } from "@/lib/week-rows";

import { word } from "@/lib/customer-words";
import { getSettings } from "@/lib/settings";
import { CALENDAR_SPANS, calendarSpansOn, pickSpan } from "@/lib/calendar-spans";
import { saveCalendarSpansAction } from "./spans-actions";
import { mutzeTimeLabel } from "@/lib/mutze-night";
import { formatMoney } from "@/lib/money";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; day?: string; span?: string; spansSaved?: string; spansErr?: string }>;
}) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names in the Owner's words (Settings > Wording)
  const staff = await requireAdmin();
  const sp = await searchParams;
  const today = todayISO();
  // 35 = 5 weeks, like a month (Nov 28, 2026); only the lengths the Owner left on (settings plan, step 4)
  const spansOn = calendarSpansOn((await getSettings()).calendarSpansOff);
  const cutoff = (await getSettings()).mutzeNightCutoff;
  const { pickupBy: PICKUP_BY } = rentalTimes((await getSettings()) as unknown as Record<string, unknown>); // item 42
  const span: number = pickSpan(sp.span ?? 7, spansOn);
  const dayParam = sp.day && isValidISO(sp.day) ? sp.day : null;
  // Sunday-Shabbes weeks (Abraham); week rows (Nov 28, 2026, 7:43 PM): it always starts on a Sunday, this week first
  const start = weekStart(sp.start && isValidISO(sp.start) ? sp.start : sundayOf(dayParam ?? today));
  const end = addDays(start, span - 1);
  const days = daysBetween(start, end);
  const selected = dayParam ?? (days.includes(today) ? today : start);

  const [cats, prods, usage, runs] = await Promise.all([
    db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id)),
    db.select().from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.id)),
    getUsage(start, addDays(end, 1)),
    runsForDay(selected),
  ]);
  // Free and bookable counts use the shared laser gun packs (Nov 24, 2026); the booked counts stay each item's own
  const stockExtrasOn = ((st0) => st0.accessoryStockCheck === true || st0.rentalBuffersOn === true)((await getSettings()) as unknown as Record<string, unknown>); // Main's audit (Dec 3)
  const pooled = copyUsage(usage); // keeps WF-19's mark (blockPickupDay On: Can book checks the pickup day too)
  applyLaserPools(pooled, await laserPoolInfo());

  const q = (o: Record<string, string | number>) =>
    "/admin/calendar?" + new URLSearchParams({ start, span: String(span), day: selected, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) }).toString();

  const schedSt = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const schedLib = await import("@/lib/staff-schedules");
  const staffNames = schedLib.schedulesOn(schedSt) ? (await db.select({ name: schema.adminUsers.name, active: schema.adminUsers.active }).from(schema.adminUsers)).filter((u) => u.active).map((u) => u.name) : null;
  const working = staffNames ? (d: string) => schedLib.workingOn(schedLib.parseSchedules(schedSt.staffSchedules), staffNames, d) : null;
  // New plan A367 A369 A370 A371 A372 (Dec 3, 2026): each behind its own switch, all Off = the Calendar as today
  const CR = await import("@/lib/calendar-reports");
  const moneyOk = staff.role === "owner" || (await (await import("@/lib/staff-perms")).can(staff as never, "action:dashboardMoney"));
  const dayRevenue = CR.calendarRevenueOn(schedSt) && moneyOk ? await CR.dailyRevenue(start, end) : null;
  const dayJobs = CR.calendarJobsOn(schedSt) ? await CR.jobsByDay(start, end) : null;
  const hover = CR.hoverParts(schedSt);
  const conflictsOn = CR.calendarConflictsOn(schedSt);
  const parksOn = CR.parkEventsOn(schedSt);
  return (
    <div className="w-full">
      {staff.role !== "owner" && <StaffGreeting staff={staff} as="p" className="mb-3 text-xl font-black sm:text-2xl" />}
      {staff.role === "secretary" && <MyTasksCard staff={staff} />}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <DateRangeHeading title={word("calendar.title")} from={start} to={end} />
          <p className="text-sm font-semibold text-navy" data-month-title>{monthsTitle(days)}</p>
          <p className="text-xs text-muted" data-week-rows-help>{word("calendar.help")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Deep check A-18: Weather Day, only when the Owner turned the tools on */}
          {((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).weatherToolsOn === true && <Link className="btn-ghost" href={`/admin/calendar/weather?d=${sp.day ?? today}`} data-weather-day>Weather Day</Link>}
          {/* Abraham, Nov 28, 2026, 7:43 PM: "I wanna can change every week": ‹ › one week, « » a month, This week comes back */}
          <Link className="btn-ghost" href={q({ start: shiftMonthWeeks(start, -1) })} title="Previous month" aria-label="Previous month" data-prev-month>«</Link>
          <Link className="btn-ghost" href={q({ start: shiftWeeks(start, -1) })} title="Previous week" aria-label="Previous week" data-prev-week>‹</Link>
          <Link className="btn-ghost" href={q({ start: sundayOf(today), day: today })} data-this-week>{word("calendar.thisWeek")}</Link>
          <Link className="btn-ghost" href={q({ start: shiftWeeks(start, 1) })} title="Next week" aria-label="Next week" data-next-week>›</Link>
          <Link className="btn-ghost" href={q({ start: shiftMonthWeeks(start, 1) })} title="Next month" aria-label="Next month" data-next-month>»</Link>
          {CALENDAR_SPANS.filter(([s]) => spansOn.includes(s)).map(([s, label]) => (
            <Link key={s} className={`btn-ghost ${s === span ? "!border-navy" : ""}`} href={q({ span: s })} data-span={s}>
              {label}
            </Link>
          ))}
          {/* Search a date (Abraham, Nov 17, 2026): opens that date's week with the day chosen */}
          <form action="/admin/calendar" className="flex items-center gap-1" data-date-search>
            <input type="hidden" name="span" value={span} />
            <input type="date" name="day" defaultValue={dayParam ?? ""} className="input !w-auto !py-1.5" aria-label="Search a date" required />
            <button className="btn-ghost">Go</button>
          </form>
          <Link className="btn-ghost" href={`/admin/bookings-by-date?date=${selected}`} data-day-bookings-link>Bookings by Date</Link>
          {selected >= today && <Link className="btn" href={`/admin/pos?date=${selected}`}>+ New Booking</Link>}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-sm" style={{ minWidth: 260 + days.length * (span > 7 ? 64 : 110) }}>
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-56 border-b border-line bg-white px-4 py-3 text-left text-xs font-semibold text-muted">
                Item (Units Owned)
              </th>
              {days.map((d) => (
                <th key={d} className={`border-b border-l border-line px-1 py-2 text-center text-xs font-semibold ${d === today ? "text-coral" : "text-muted"}`} data-past={d < today || undefined} data-today={d === today || undefined}>
                  {/* Bookings by Date (Abraham, Dec 1, 2026, 4:36 PM ET): a past day opens that day's bookings (view only; it can't be booked) */}
                  <Link href={d < today ? `/admin/bookings-by-date?date=${d}` : q({ day: d })} data-past-day-link={d < today || undefined} className={`block rounded-lg py-1 ${d === selected ? "bg-navy text-white" : d < today ? PAST_DAY_CLASS : d === today ? "ring-2 ring-coral" : ""}`}>
                    {d === today && <span className="block text-[10px] font-black">{word("calendar.today")}</span>}
                    {weekdayShort(d)} {dayOfMonth(d)}
                    {/* Deep check A-31: who works this day (only when the Owner turned staff schedules on) */}
                    {working && <span className="block text-[10px] font-normal" data-working>{working(d).join(", ") || "No one"}</span>}
                    <HebrewDay yi dayOnly iso={d} className="block text-[10px] font-normal" />
                    {/* Every Yom Tov / holiday name in English, with the day of Chanukah (Abraham, Nov 17, 2026) */}
                    {dayHolidays(d).map((n) => (
                      <span key={n.en} className={`block px-0.5 text-[10px] font-semibold leading-tight ${d === selected || d < today ? "text-white" : "text-[#6B3FA0]"}`} data-holiday-en>
                        <bdi dir="rtl" lang="he">{n.he}</bdi> ({n.en})
                      </span>
                    ))}
                    {dayRevenue && <span className="block text-[10px] font-bold" data-day-revenue>{formatMoney(dayRevenue.get(d) ?? 0)}</span>}
                    {dayJobs && ((j) => j && (
                      <span className="mt-0.5 flex flex-wrap justify-center gap-0.5 text-[10px] font-bold" data-day-jobs>
                        {j.deliveries > 0 && <span className={`rounded px-1 ${CR.JOB_COLORS.deliveries}`} title="Deliveries">{j.deliveries} Out</span>}
                        {j.returns > 0 && <span className={`rounded px-1 ${CR.JOB_COLORS.returns}`} title="Returns">{j.returns} Back</span>}
                        {j.single > 0 && <span className={`rounded px-1 ${CR.JOB_COLORS.single}`} title="One-day rentals">{j.single} One Day</span>}
                        {j.multi > 0 && <span className={`rounded px-1 ${CR.JOB_COLORS.multi}`} title="Multi-day rentals">{j.multi} Multi-Day</span>}
                      </span>
                    ))(dayJobs.get(d))}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => {
              const items = prods.filter((p) => p.categoryId === c.id && p.active);
              if (!items.length) return null;
              return [
                <tr key={`c${c.id}`}>
                  <td colSpan={days.length + 1} className="bg-bg px-4 py-1.5 text-xs font-semibold tracking-wider text-muted">
                    {c.ivrDigit ? `${c.ivrDigit} · ` : ""}{c.name}
                  </td>
                </tr>,
                ...items.map((p) => (
                  <tr key={p.id}>
                    <td className="sticky left-0 z-10 border-b border-line bg-white px-4 py-2 font-bold">
                      {p.name} <span className="font-normal text-muted">({p.quantity})</span>
                    </td>
                    {days.map((d) => {
                      const u = usage.get(p.id)?.get(d) ?? { event: 0, pickup: 0, between: 0, held: 0 };
                      const free = freeOnDay(p.quantity, pooled, p.id, d);
                      const canBook = bookableQty(p.quantity, pooled, p.id, d);
                      let cls = "bg-[#E3F8EF] text-[#13895C]";
                      let label = `${free} free`;
                      if (u.held > 0) {
                        cls = "border border-dashed border-sky bg-[repeating-linear-gradient(45deg,#E5F3FF,#E5F3FF_6px,#fff_6px,#fff_12px)] text-[#1170C0]";
                        label = `${free} · ${u.held} held`;
                      } else if (free === 0 && u.event > 0) {
                        cls = "bg-[#FFE6E4] text-[#C83A2F]";
                        label = "Booked";
                      } else if (free === 0) {
                        // out on a day between delivery and pickup (Nov 24, 2026: the pickup day itself no longer blocks)
                        cls = "bg-[#FFE6E4] text-[#C83A2F]";
                        label = "Booked";
                      } else if (u.pickup > 0 && u.event === 0) {
                        cls = "bg-[#FFF4D6] text-[#A87800]";
                        label = `${free} · pickup`;
                      } else if (u.event > 0) {
                        cls = "bg-[#FFE6E4] text-[#C83A2F]";
                        label = `${free} free`;
                      }
                      const over = conflictsOn ? CR.overBy(p.quantity, u) : 0;
                      if (over > 0) {
                        cls = "bg-[#1F2937] text-white";
                        label = `Over by ${over}`;
                      }
                      const title = hover.length ? CR.hoverText(p.name, dualDate(d), hover, { event: u.event, pickup: u.pickup, between: u.between ?? 0, free, bookable: canBook }) : `${p.name} on ${dualDate(d)}: ${u.event} delivering, ${u.pickup} being picked up (free again the same day), ${u.between ?? 0} still out, ${free} free that day; ${canBook} bookable for an event this day${stockExtrasOn ? " before accessories and cleaning days (New Booking checks those)" : ""}.`;
                      return (
                        <td key={d} className="border-b border-l border-line p-1">
                          <Link
                            // a day that is over opens its bookings, never a new booking (Nov 28, 2026)
                            href={canBook > 0 && d >= today ? `/admin/pos?date=${d}&product=${p.id}` : q({ day: d })}
                            title={title}
                            className={`grid h-11 place-items-center rounded-lg text-xs font-extrabold ${d < today ? PAST_DAY_CLASS : cls}`}
                          >
                            {span > 7 ? (label === "Booked" || label === "Pickup" || over > 0 ? label : free) : label}
                          </Link>
                        </td>
                      );
                    })}
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted">
        <span><i className="mr-1.5 inline-block h-3.5 w-3.5 rounded bg-[#E3F8EF] align-[-2px]" />{word("calendar.legendAvailable")}</span>
        <span><i className="mr-1.5 inline-block h-3.5 w-3.5 rounded bg-[#FFE6E4] align-[-2px]" />{word("calendar.legendBooked")}</span>
        <span><i className="mr-1.5 inline-block h-3.5 w-3.5 rounded bg-[#FFF4D6] align-[-2px]" />{word("calendar.legendPickup")}</span>
        <span><i className="mr-1.5 inline-block h-3.5 w-3.5 rounded border border-dashed border-sky bg-[#E5F3FF] align-[-2px]" />{word("calendar.legendCart")}</span>
        <span><i className="mr-1.5 inline-block h-3.5 w-3.5 rounded bg-[#4B5563] align-[-2px]" />{word("calendar.legendOver")}</span>
        <span>{word("calendar.clickHint")}</span>
      </div>

      <div className="card mt-5 grid gap-6 p-5 md:grid-cols-2">
        {(["delivery", "pickup"] as const).map((kind) => {
          const list = runs.filter((r) => r.kind === kind);
          return (
            <div key={kind}>
              <h2 className="mb-3 font-bold">
                {kind === "delivery" ? "Deliveries" : "Pickups"} · <DualDate yi iso={selected} />
                {dayHolidays(selected).map((n) => (
                  <span key={n.en} className="ml-1 text-sm font-semibold text-[#6B3FA0]">
                    · <bdi dir="rtl" lang="he">{n.he}</bdi> ({n.en})
                  </span>
                ))}
              </h2>
              {list.length === 0 && <p className="text-sm text-muted">None.</p>}
              {list.map((r) => (
                <Link key={r.id} href={orderPath(r.id)} className="mb-2 flex items-start gap-3 rounded-xl bg-bg p-3 hover:bg-[#ECF1F9]">
                  {/* a Mutze Shabbos delivery shows its own time, also after midnight (Abraham, Dec 1, 2026, 4:54 PM ET) */}
                  <b className="min-w-14 whitespace-nowrap" data-run-time>{kind === "delivery" ? (mutzeTimeLabel(r.event_date, r.delivery_time, cutoff) ?? "9–12") : `By ${PICKUP_BY}`}</b>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{r.items}</span>
                    {parksOn && kind === "delivery" && ((pk) => pk && <span className="ml-2 rounded bg-[#E3F8EF] px-1.5 text-xs font-bold text-[#13895C]" data-park-event>Park: {pk}</span>)(CR.parkOf(r.delivery_address, schedSt))}
                    <span className="block text-sm text-muted">
                      Order number {orderNumber(r.id)} · {r.customer_name} · {formatPhone(r.customer_phone)} · {r.delivery_address}
                    </span>
                  </span>
                  <StatusBadge status={r.status} />
                </Link>
              ))}
            </div>
          );
        })}
        {/* Staff holds (Abraham, Nov 26, 2026): reserved, not going out (so never in Deliveries or Pickups) */}
        {await (async () => {
          const held = await staffHoldsForDay(selected);
          if (!held.length) return null;
          return (
            <div className="md:col-span-2" data-calendar-holds>
              <h2 className="mb-3 font-bold">{word("calendar.onHold")}</h2>
              {held.map((r) => (
                <Link key={r.id} href={orderPath(r.id)} className="mb-2 flex items-start gap-3 rounded-xl bg-bg p-3 hover:bg-[#ECF1F9]">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{r.items}</span>
                    <span className="block text-sm text-muted">Order number {orderNumber(r.id)} · {r.customer_name} · {holdUntilLabel(new Date(r.hold_expires_at))}</span>
                  </span>
                  <StatusBadge status="ON_HOLD" />
                </Link>
              ))}
            </div>
          );
        })()}
      </div>
      {staff.role === "owner" && (
        /* Settings plan step 4 (Owner only): a tick per week length offered on the Calendar */
        <details className="card mt-6 p-4" data-calendar-spans open={sp.spansSaved === "1" || sp.spansErr === "1" || undefined}>
          <summary className="cursor-pointer font-bold">Week Lengths</summary>
          <p className="mt-1 text-sm text-muted">Tick the lengths the Calendar offers (Week, 2 weeks, 4 weeks, 5 weeks). An unticked length is not offered. Keep at least one ticked.{sp.spansSaved === "1" && <b className="ml-1 text-navy" data-spans-saved>Saved.</b>}{sp.spansErr === "1" && <b className="ml-1 text-[#C83A2F]" role="alert">Keep at least one length ticked.</b>}</p>
          <form action={saveCalendarSpansAction} className="mt-3">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {CALENDAR_SPANS.map(([s, label]) => (
                <label key={s} className="flex items-center gap-2">
                  <input type="checkbox" name="span" value={s} defaultChecked={spansOn.includes(s)} data-span-tick={s} />
                  {label}
                </label>
              ))}
            </div>
            <button className="btn mt-3" type="submit">Save Week Lengths</button>
          </form>
        </details>
      )}
    </div>
  );
}
