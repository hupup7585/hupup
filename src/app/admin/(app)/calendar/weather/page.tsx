import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { todayISO, isValidISO } from "@/lib/dates";
import { trustedMsg } from "@/lib/url-message";
import { orderPath } from "@/lib/order-path";
import { orderNumber } from "@/lib/order-number";
import { weatherCreditAction, weatherMessageAction, weatherMoveAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Weather Day · Hup Up Attractions", robots: { index: false } };

const money = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;

/** Deep check A-18 (Abraham, Dec 2, 2026): a day's bookings with Move, Credit for Later and Refund, when turned on. */
export default async function WeatherDayPage({ searchParams }: { searchParams: Promise<{ d?: string; m?: string; ms?: string }> }) {
  const staff = await requireAdmin();
  const sp = await searchParams;
  const day = sp.d && isValidISO(sp.d) ? sp.d : todayISO();
  const st = (await getSettings()) as never;
  const w = await import("@/lib/weather-day");
  const msg = trustedMsg(sp.m, sp.ms);
  if (!w.weatherOn(st)) {
    return (
      <div className="w-full">
        <Link href="/admin/calendar" className="text-sm font-bold text-navy">&larr; Calendar</Link>
        <h1 className="text-2xl font-black sm:text-3xl">Weather Day</h1>
        <p className="card mt-4 p-4" data-weather-off>Weather day tools are off. The Owner can turn them on in All Settings (Bookings).</p>
      </div>
    );
  }
  const rows = await w.weatherDayOrders(day);
  const owner = staff.role === "owner";
  const credit = w.creditOn(st);
  const words = w.weatherWords(st);
  return (
    <div className="w-full space-y-4">
      <div>
        <Link href="/admin/calendar" className="text-sm font-bold text-navy">&larr; Calendar</Link>
        <h1 className="text-2xl font-black sm:text-3xl">Weather Day</h1>
        <form className="mt-2 flex flex-wrap items-end gap-2">
          <label className="block"><span className="label">Day</span><input type="date" name="d" defaultValue={day} className="input" /></label>
          <button className="btn-ghost">Show Bookings</button>
        </form>
      </div>
      {msg && <p className="card p-3 text-sm font-semibold" data-weather-message>{msg}</p>}
      {!words && <p className="text-sm text-muted" data-weather-words-draft>The message to customers is a draft until the Owner approves its words in All Settings, so no message is sent.</p>}
      {!rows.length && <p className="card p-4 text-muted">No bookings on this day.</p>}
      <ul className="space-y-3" data-weather-list>
        {rows.map(({ order: o, customer: c }) => (
          <li key={o.id} className="card space-y-2 p-4" data-weather-order={o.id}>
            <div className="font-bold"><Link className="underline" href={orderPath(o.id)}>Order Number {orderNumber(o.id)}</Link> · {c?.name ?? "No name"} · Paid {money(o.paidCents)}{o.refundedCents ? `, refunded ${money(o.refundedCents)}` : ""}</div>
            <form action={weatherMoveAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="day" value={day} />
              <label className="block"><span className="label">Move to Another Day</span><input type="date" name="newDay" min={todayISO()} className="input" required /></label>
              <button className="btn-ghost">Move</button>
            </form>
            {credit && owner && (
              <form action={weatherCreditAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="day" value={day} />
                <label className="block"><span className="label">Credit for Later (Up to What Was Paid)</span><input name="amount" inputMode="decimal" className="input" placeholder="0.00" /></label>
                <button className="btn-ghost">Give Credit</button>
              </form>
            )}
            {owner && <p className="text-sm"><Link className="font-semibold text-navy underline" href={orderPath(o.id)}>Refund on the Order Page</Link> (exact amount, Owner)</p>}
            {words && (
              <form action={weatherMessageAction}>
                <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="day" value={day} />
                <button className="btn-ghost">Send the Weather Message</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
