import Link from "next/link";
import { and, eq, inArray, or } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import type { OrderStatus } from "@/lib/db/schema";
import { todayISO } from "@/lib/dates";
import { trustedMsg } from "@/lib/url-message";
import { saveScheduleGridAction } from "./actions";

export const metadata = { title: "Staff Schedule | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Shabbos"];
const ACTIVE: OrderStatus[] = ["CONFIRMED", "PENDING_PAYMENT", "DELIVERED", "NEEDS_ATTENTION"];

/** Admin idea #5 (Dec 4, 2026): staff schedule grid and routes per staff. Owner only; the grid shows while staffScheduleEditorOn is on. */
export default async function StaffSchedulePage({ searchParams }: { searchParams: Promise<{ day?: string; ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/staff-schedule");
  const sp = await searchParams;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const sch = await import("@/lib/staff-schedules");
  const editorOn = sch.scheduleEditorOn(st);
  const list = sch.parseSchedules(st.staffSchedules);
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  const names = [...new Set([...staff.map((s) => s.name), ...list.map((s) => s.name)])];
  const rowOf = (n: string) => list.find((s) => s.name.toLowerCase() === n.toLowerCase());
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? (sp.day as string) : todayISO();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  // routes per staff: each person's delivery and pickup stops on the chosen day
  const ids = staff.map((s) => s.id);
  const stops = editorOn && ids.length
    ? await db
        .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate, d: schema.orders.deliveryDriverId, p: schema.orders.pickupDriverId, address: schema.orders.deliveryAddress, time: schema.orders.deliveryTime })
        .from(schema.orders)
        .where(and(inArray(schema.orders.status, ACTIVE), or(and(eq(schema.orders.eventDate, day), inArray(schema.orders.deliveryDriverId, ids)), and(eq(schema.orders.pickupDate, day), inArray(schema.orders.pickupDriverId, ids)))))
    : [];
  return (
    <div className="w-full max-w-4xl">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Staff Schedule</p>
      <h1 className="text-2xl font-black sm:text-3xl">Staff Schedule</h1>
      <p className="mb-4 mt-1 text-muted">Tick the days each person works and type their days off. No days ticked means every day. Someone with no line counts as working.</p>
      {ok && <p className="mb-3 font-semibold text-navy" role="status">{ok}</p>}
      {err && <p className="mb-3 font-bold text-coral-dark" role="alert">{err}</p>}
      <p className="mb-3 text-sm">Staff schedules: <strong>{sch.schedulesOn(st) ? "On" : "Off"}</strong> · Grid editor: <strong>{editorOn ? "On" : "Off"}</strong> · Refuse a stop for someone off: <strong>{st.staffScheduleBlockOff === true ? "On" : "Off"}</strong>. <Link className="font-semibold text-navy underline" href="/admin/config?q=Staff%20Schedule">Change the Switches</Link></p>
      {!editorOn ? (
        <section className="card p-4" data-staff-schedule-off>
          <p>The grid editor is Off. Today the schedules are typed as text in <Link className="font-semibold text-navy underline" href="/admin/config?q=staffSchedules">All Settings</Link>.</p>
          {list.length > 0 && <pre className="mt-2 whitespace-pre-wrap text-sm">{sch.formatSchedules(list)}</pre>}
        </section>
      ) : (
        <>
          <form action={saveScheduleGridAction} className="card mb-4 overflow-x-auto p-4" data-staff-schedule-grid>
            <input type="hidden" name="count" value={names.length} />
            <table className="w-full text-sm">
              <thead><tr><th className="th text-left">Name</th>{DAYS.map((d) => <th key={d} className="th">{d.slice(0, 3)}</th>)}<th className="th text-left">Days off (Year-Month-Day, Commas)</th></tr></thead>
              <tbody>
                {names.map((n, i) => {
                  const r = rowOf(n);
                  return (
                    <tr key={n}>
                      <td className="td font-semibold">{n}<input type="hidden" name={`name.${i}`} value={n} /></td>
                      {DAYS.map((d, k) => <td key={d} className="td text-center"><input type="checkbox" aria-label={`${n} ${d}`} className="h-5 w-5" name={`day.${i}`} value={k} defaultChecked={r ? r.days === null || r.days.includes(k) : false} /></td>)}
                      <td className="td"><input className="input w-full" name={`off.${i}`} aria-label={`${n} days off`} defaultValue={r?.off.join(", ") ?? ""} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button className="btn-dark mt-3 min-h-11">Save Schedule</button>
          </form>
          <section className="card p-4" data-routes-per-staff>
            <h2 className="text-xl font-black">Routes per Staff</h2>
            <form className="my-2 flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm font-semibold">Day<input type="date" name="day" className="input" defaultValue={day} /></label><button className="btn-ghost min-h-11">Show</button></form>
            <ul className="grid gap-3 text-sm">
              {staff.map((s) => {
                const mine = stops.filter((o) => (o.d === s.id && o.eventDate === day) || (o.p === s.id && o.pickupDate === day));
                const works = sch.worksOn(list, s.name, day);
                if (!mine.length && !works) return <li key={s.id}><strong>{s.name}</strong>: Off This Day</li>;
                return (
                  <li key={s.id} data-staff-route={s.name}>
                    <strong>{s.name}</strong>{works ? "" : " (Off This Day by the schedule)"}: {mine.length ? "" : "no stops"}
                    {mine.length > 0 && <ol className="list-decimal pl-5">{mine.map((o) => <li key={`${o.id}-${o.d === s.id && o.eventDate === day ? "d" : "p"}`}><Link className="underline" href={`/admin/orders/${o.id}`}>Order {o.id}</Link> · {o.d === s.id && o.eventDate === day ? "Delivery" : "Pickup"}{o.time ? ` · ${o.time}` : ""}{o.address ? ` · ${o.address}` : ""}</li>)}</ol>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-sm"><Link className="font-semibold text-navy underline" href={`/admin/route-planner?day=${day}`}>Open the Route Planner for This Day</Link></p>
          </section>
        </>
      )}
    </div>
  );
}
