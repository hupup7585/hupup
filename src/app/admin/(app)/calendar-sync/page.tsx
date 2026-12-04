import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { excludedOrders } from "@/lib/google-calendar";
import { orderNumber } from "@/lib/order-number";
import { calendarExcludeAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar Sync · Hup Up Attractions" };

/**
 * Google Calendar sync (CR-B133, A786-A788; Dec 3, 2026): its state, and the orders left out of the calendar (A788).
 * Owner only. The switches are in Settings (System): calendarSyncOn, calendarCompanyId, calendarStaffOn.
 */
export default async function CalendarSyncPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await requireOwner("/admin/calendar-sync");
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const on = st.calendarSyncOn === true;
  const ready = on && String(st.calendarCompanyId ?? "").trim() !== "" && Boolean(process.env.GOOGLE_CALENDAR_SA_JSON);
  const left = await excludedOrders();
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-2xl font-bold">Calendar Sync</h1>
      <p className="mb-4 text-muted">Deliveries and pickups on the company Google calendar, updated every 3 hours.</p>
      <div className="card mb-4 p-4 text-sm" data-calendar-state>
        {!on ? "Off. Turn it on in Settings (System): Google Calendar sync." : ready ? "On and set up." : "On, but not set up yet: the company calendar id (Settings) and the service account key (GOOGLE_CALENDAR_SA_JSON) are both needed."}
      </div>
      {sp.err && <p className="mb-3 rounded-lg bg-coral/10 px-3 py-2 text-sm font-semibold text-coral-dark" role="alert">{sp.err === "order" ? "No order with that number." : "Only the Owner can change this."}</p>}
      {sp.ok && <p className="mb-3 rounded-lg bg-mint/20 px-3 py-2 text-sm font-semibold" role="status">Saved. The next run updates the calendar.</p>}
      <h2 className="mb-2 text-lg font-bold">Orders Left Out of the Calendar</h2>
      <form action={calendarExcludeAction} className="card mb-3 flex flex-wrap items-end gap-2 p-4">
        <label className="text-sm font-semibold">
          Order Number
          <input name="order" inputMode="numeric" className="input ml-2 w-32" />
        </label>
        <input type="hidden" name="exclude" value="1" />
        <button className="btn-ghost">Leave Out</button>
      </form>
      <div className="card divide-y divide-line" data-calendar-excluded>
        {left.map((id) => (
          <form key={id} action={calendarExcludeAction} className="flex items-center justify-between px-4 py-2 text-sm">
            <span className="font-semibold">Order number {orderNumber(id)}</span>
            <input type="hidden" name="order" value={orderNumber(id)} />
            <input type="hidden" name="exclude" value="0" />
            <button className="font-semibold underline">Put Back</button>
          </form>
        ))}
        {!left.length && <p className="px-4 py-6 text-center text-muted">No orders left out.</p>}
      </div>
    </div>
  );
}
