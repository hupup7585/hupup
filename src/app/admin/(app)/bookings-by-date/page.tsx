import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { orderNumber } from "@/lib/orders";
import { orderPath } from "@/lib/order-path";
import { StatusBadge } from "@/components/StatusBadge";
import DualDate from "@/components/DualDate";
import { mutzeTimeLabel, staffToday } from "@/lib/mutze-night";
import { getSettings } from "@/lib/settings";
import PrintButton from "@/components/staff/PrintButton";
import { bookingsForDay, bookingsForRange, dayOrToday, daySums, nextDay, orderTotal, prevDay, rangeDays, rangeOn, RANGE_MAX_DAYS, type DayBooking } from "@/lib/bookings-by-date";

export const metadata = { title: "Bookings by Date · Hup Up Attractions", robots: { index: false } };

/**
 * Bookings by Date (Abraham, Dec 1, 2026, 4:36 PM ET): every order for one date, any date past or future, with the
 * day's count and money. Owner and Secretary. Viewing only: a past day can be looked at, never booked.
 */
export default async function BookingsByDatePage({ searchParams }: { searchParams: Promise<{ date?: string; to?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // status names in the Owner's words
  await requireAdmin();
  const st = await getSettings();
  const cutoff = st.mutzeNightCutoff;
  // staff "today": from midnight until the cut-off on a Sunday it is still the Saturday (Mutze Shabbos night, Dec 1, 2026)
  const today = staffToday(new Date(), cutoff);
  const sp = await searchParams;
  const day = dayOrToday(sp.date, today);
  // decided item A15 (Off by default): a date range, print and Download CSV
  const ranged = rangeOn(st as unknown as Record<string, unknown>);
  const range = ranged && sp.to && sp.to !== day ? rangeDays(day, sp.to) : null;
  if (range) return <RangeView days={range} cutoff={cutoff} asked={sp.to!} />;
  const { rentals, pickups } = await bookingsForDay(day);
  const sums = daySums(rentals);
  const href = (d: string) => `/admin/bookings-by-date?date=${d}`;

  return (
    <div className="w-full">
      <h1 className="mb-1 text-3xl font-black text-navy">Bookings by Date</h1>
      <p className="mb-4 text-lg font-bold text-navy" data-day-title>
        <DualDate yi iso={day} />
        {day < today && <span className="ml-2 rounded bg-[#4B5563] px-2 py-0.5 text-xs font-bold text-white" data-past-day>Past Day</span>}
        {day === today && <span className="ml-2 rounded bg-coral px-2 py-0.5 text-xs font-bold text-white">Today</span>}
      </p>

      <div className="card mb-5 flex flex-wrap items-end gap-2 p-4" data-day-nav>
        <Link className="btn-ghost" href={href(prevDay(day))} data-prev-day>‹ Previous Day</Link>
        <Link className="btn-ghost" href={href(today)} data-today-link>Today</Link>
        <Link className="btn-ghost" href={href(nextDay(day))} data-next-day>Next Day ›</Link>
        <form action="/admin/bookings-by-date" className="flex items-end gap-2" data-date-search>
          <label className="block">
            <span className="label">Any Date</span>
            <input type="date" name="date" defaultValue={day} className="input !w-auto" required />
          </label>
          {ranged && (
            <label className="block">
              <span className="label">To (Optional)</span>
              <input type="date" name="to" className="input !w-auto" />
            </label>
          )}
          <button className="btn-dark">Show</button>
        </form>
        {ranged && (
          <>
            <PrintButton label="Print" />
            <a className="btn-ghost" href={`/api/admin/bookings-by-date/export?date=${day}`} data-day-csv>Download CSV</a>
          </>
        )}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3" data-day-sums>
        <div className="card p-4"><div className="text-sm text-muted">Bookings</div><div className="text-2xl font-black text-navy" data-day-count>{sums.count}</div>{sums.cancelled > 0 && <div className="text-xs text-muted">+ {sums.cancelled} cancelled (not counted)</div>}</div>
        <div className="card p-4"><div className="text-sm text-muted">Total</div><div className="text-2xl font-black text-navy" data-day-total>{formatMoney(sums.totalCents)}</div></div>
        <div className="card p-4"><div className="text-sm text-muted">Paid</div><div className="text-2xl font-black text-navy" data-day-paid>{formatMoney(sums.paidCents)}</div></div>
      </div>

      <h2 className="mb-2 text-xl font-bold text-navy">Rentals on This Day</h2>
      <BookingTable rows={rentals} empty="No bookings on this day." section="rentals" cutoff={cutoff} />

      <h2 className="mb-2 mt-8 text-xl font-bold text-navy">Pickups on This Day</h2>
      <p className="mb-2 text-sm text-muted">Orders rented on an earlier day and picked up on this day.</p>
      <BookingTable rows={pickups} empty="No other pickups on this day." section="pickups" cutoff={cutoff} />
    </div>
  );
}

/** Decided item A15: every day of the range in turn (up to RANGE_MAX_DAYS days), with the range's count and money. */
async function RangeView({ days, cutoff, asked }: { days: string[]; cutoff: unknown; asked: string }) {
  const list = await bookingsForRange(days);
  const sums = daySums(list.flatMap((d) => d.rentals));
  const last = days[days.length - 1];
  return (
    <div className="w-full" data-range-view>
      <h1 className="mb-1 text-3xl font-black text-navy">Bookings by Date</h1>
      <p className="mb-4 text-lg font-bold text-navy" data-range-title>
        <DualDate iso={days[0]} /> to <DualDate iso={last} />
      </p>
      {last < asked && <p className="mb-3 text-sm text-muted" data-range-cut>Up to {RANGE_MAX_DAYS} days are shown at a time.</p>}
      <div className="card no-print mb-5 flex flex-wrap items-end gap-2 p-4">
        <Link className="btn-ghost" href={`/admin/bookings-by-date?date=${days[0]}`}>One Day</Link>
        <PrintButton label="Print" />
        <a className="btn-ghost" href={`/api/admin/bookings-by-date/export?date=${days[0]}&to=${last}`} data-range-csv>Download CSV</a>
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><div className="text-sm text-muted">Bookings</div><div className="text-2xl font-black text-navy" data-range-count>{sums.count}</div></div>
        <div className="card p-4"><div className="text-sm text-muted">Total</div><div className="text-2xl font-black text-navy">{formatMoney(sums.totalCents)}</div></div>
        <div className="card p-4"><div className="text-sm text-muted">Paid</div><div className="text-2xl font-black text-navy">{formatMoney(sums.paidCents)}</div></div>
      </div>
      {list.map((d) => (
        <section key={d.day} className="mb-8" data-range-day={d.day}>
          <h2 className="mb-2 text-xl font-bold text-navy"><DualDate yi iso={d.day} /></h2>
          <BookingTable rows={d.rentals} empty="No bookings on this day." section="rentals" cutoff={cutoff} />
          {d.pickups.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 text-lg font-bold text-navy">Pickups on This Day</h3>
              <BookingTable rows={d.pickups} empty="" section="pickups" cutoff={cutoff} />
            </>
          )}
        </section>
      ))}
    </div>
  );
}

function BookingTable({ rows, empty, section, cutoff }: { rows: DayBooking[]; empty: string; section: string; cutoff: unknown }) {
  return (
    <div className="card overflow-x-auto p-4" data-day-section={section}>
      <table className="w-full min-w-[960px] text-sm">
        <thead>
          <tr>
            {["Order Number", "Customer", "Phone", "Items", "Delivery Time", "Address", "Total", "Paid", "Status"].map((h) => (
              <th key={h} className="th">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className={`hover:bg-bg ${o.status === "CANCELLED" ? "opacity-60" : ""}`} data-day-order={o.id}>
              <td className="td font-bold"><Link className="text-navy underline-offset-2 hover:underline" href={orderPath(o.id)}>{orderNumber(o.id)}</Link></td>
              <td className="td">{o.customer_name ?? <span className="text-muted">Caller in progress</span>}</td>
              <td className="td whitespace-nowrap">{o.customer_phone ? <a className="text-navy hover:underline" href={`tel:${o.customer_phone}`}>{formatPhone(o.customer_phone)}</a> : "—"}</td>
              <td className="td">{o.items ?? "—"}</td>
              {/* an after-midnight Mutze Shabbos shows as "Mutze Shabbos, 12:15 AM" (Abraham, Dec 1, 2026, 4:54 PM ET) */}
              <td className="td" data-delivery-time>{mutzeTimeLabel(o.event_date, o.delivery_time, cutoff) ?? o.delivery_time ?? "—"}</td>
              <td className="td">{o.delivery_address ?? "—"}</td>
              <td className="td font-bold whitespace-nowrap">{formatMoney(orderTotal(o))}</td>
              <td className="td whitespace-nowrap">{formatMoney(o.paid_cents)}</td>
              <td className="td"><StatusBadge status={o.status} paidCents={o.paid_cents} /></td>
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={9} className="td py-6 text-center text-muted">{empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
