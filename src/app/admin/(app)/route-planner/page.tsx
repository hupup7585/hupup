import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { dualDate } from "@/lib/dual-date";
import { formatMoney } from "@/lib/money";
import { addDays, isValidISO, todayISO } from "@/lib/dates";
import { db, schema } from "@/lib/db";
import { customStopAction, googleCheckAction, lockAction, minutesAction, optimizeAction, removeCustomAction, routeVehicleAction, splitAction, unscheduleAction } from "./actions";

export const metadata = { title: "Route Planner · Admin" };
export const dynamic = "force-dynamic";

const COLORS = ["#1D4E89", "#C83A2F", "#13895C", "#A87800", "#6B3FA0", "#0E7490", "#BE185D"];

/** New plan routing (Dec 3, 2026). Owner and Secretary. Not found while routePlannerOn is Off. */
export default async function RoutePlannerPage({ searchParams }: { searchParams: Promise<{ d?: string; by?: string; rm?: string; rms?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const R = await import("@/lib/route-planner");
  if (!R.routePlannerOn(st)) notFound();
  const sp = await searchParams;
  const msg = trustedMsg(sp.rm, sp.rms);
  const today = todayISO();
  const day = sp.d && isValidISO(sp.d) ? sp.d : today;
  const by = sp.by === "time" ? "time" : "distance";
  const p = await R.plan(day, st);
  const ops = await R.operations(day, today, st);
  const { clockText } = await import("@/lib/event-details");
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const vehicles = await db.select().from(schema.vehicles);
  const vName = new Map(vehicles.map((v) => [v.id, v.name]));
  const fuel = R.namedLines(st.vehicleFuel);
  const splits = await R.splitsFor([...new Set(p.stops.map((s) => s.orderId).filter(Boolean))]);
  const drivers = [...p.routes.keys()];
  // Admin idea #6 (routeMapVia "grid" = today, routeGoogleTimesOn Off): a real Google map or link per route
  const G = await import("@/lib/route-google");
  const mapVia = G.routeMapVia(st);
  const embedKey = process.env.GOOGLE_MAPS_EMBED_KEY;
  const stockAddr = String(st.stockAddress ?? "").trim() || null;
  const color = (d: number | null) => (d === null ? "#6B7280" : COLORS[drivers.indexOf(d) % COLORS.length]);
  // A543: pins on a plain grid (no paid map): positions from the saved map points
  const pts = p.stops.filter((s) => s.pt);
  const all = [...pts.map((s) => s.pt!), ...(p.start ? [p.start] : [])];
  const minLat = Math.min(...all.map((x) => x.lat)), maxLat = Math.max(...all.map((x) => x.lat));
  const minLng = Math.min(...all.map((x) => x.lng)), maxLng = Math.max(...all.map((x) => x.lng));
  const X = (lng: number) => 20 + ((lng - minLng) / (maxLng - minLng || 1)) * 560;
  const Y = (lat: number) => 20 + ((maxLat - lat) / (maxLat - minLat || 1)) * 260;
  const hid = (extra: Record<string, string | number> = {}) => (
    <>
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="by" value={by} />
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );
  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black sm:text-3xl">Route Planner · {dualDate(day)}</h1>
        <div className="flex flex-wrap gap-2">
          <Link className="btn-ghost" href={`/admin/route-planner?d=${addDays(day, -1)}&by=${by}`}>Day Before</Link>
          <Link className="btn-ghost" href={`/admin/route-planner?d=${addDays(day, 1)}&by=${by}`}>Next Day</Link>
          <Link className="btn-ghost" href={`/admin/deliveries?day=${day}`}>Deliveries</Link>
        </div>
      </div>
      {msg && <p className="card p-3 text-sm font-semibold" role="status">{msg}</p>}
      <section className="card grid gap-2 p-4 text-sm sm:grid-cols-5" data-route-ops>
        <div><b className="block text-lg">{ops.conflicts}</b>Conflicts</div>
        <div><b className="block text-lg">{ops.unscheduled}</b>Stops With No Driver</div>
        <div><b className="block text-lg">{ops.latePickups.length}</b>Late Pickups</div>
        <div><b className="block text-lg">{ops.openPullSheets}</b>Pull Sheet Stops Not Closed</div>
        <div><b className="block text-lg">{ops.miles} mi</b>{ops.costCents ? `About ${formatMoney(ops.costCents)}` : "Estimated Miles"}</div>
      </section>
      {pts.length > 0 && (
        <section className="card p-4" data-route-map>
          <h2 className="mb-2 text-lg font-extrabold">Map of the Stops</h2>
          <svg viewBox="0 0 600 300" className="w-full rounded bg-[#F5F7FB]" role="img" aria-label="Stops placed by their map points">
            {p.start && <rect x={X(p.start.lng) - 6} y={Y(p.start.lat) - 6} width="12" height="12" fill="#111827"><title>Start</title></rect>}
            {pts.map((s) => (
              <g key={s.key}>
                <circle cx={X(s.pt!.lng)} cy={Y(s.pt!.lat)} r="9" fill={color(s.driverId)}><title>{`${s.label}, ${s.address}`}</title></circle>
                <text x={X(s.pt!.lng)} y={Y(s.pt!.lat) + 4} textAnchor="middle" fontSize="9" fill="#fff">{s.orderId || "+"}</text>
              </g>
            ))}
          </svg>
          <p className="mt-1 text-xs text-muted">Each colour is one driver; grey has no driver. The black square is the start. North is up; this is not a street map.</p>
        </section>
      )}
      {p.conflicts.length > 0 && (
        <section className="card p-4 text-sm" data-route-conflicts>
          <h2 className="mb-2 text-lg font-extrabold">Conflicts</h2>
          <ul className="list-disc pl-5">{p.conflicts.map((c, i) => <li key={i}>{c.text}</li>)}</ul>
        </section>
      )}
      <form action={optimizeAction} className="card flex flex-wrap items-end gap-2 p-4 text-sm" data-route-optimize>
        {hid()}
        <label className="block"><span className="label">Order By</span><select name="by" defaultValue={by} className="input"><option value="distance">Distance</option><option value="time">Arrive-by Time</option></select></label>
        <button className="btn" type="submit">Order Every Route in One Click</button>
        <p className="w-full text-muted">Locked stops keep their place. The order is saved as the stop order on Deliveries, where Up and Down still work. Drive times are estimates: straight-line miles times {R.roadFactor(st)} at {R.avgMph(st)} miles an hour, plus {R.stopMinutes(st)} minutes on site.</p>
      </form>
      <div className="grid gap-4 lg:grid-cols-2" data-route-cards>
        {[...p.routes].map(([d, r]) => {
          const vIds = [...new Set(r.rows.map((s) => s.vehicleId).filter((v): v is number => v !== null))];
          return (
            <section key={d} className="card p-4 text-sm" style={{ borderTop: `4px solid ${color(d)}` }}>
              <h2 className="text-lg font-extrabold">{users.get(d) ?? "Driver"}</h2>
              <p className="mb-2 text-muted">{r.rows.length} stops · {r.miles} mi · {vIds.map((v) => `${vName.get(v) ?? "Vehicle"}${fuel.get((vName.get(v) ?? "").toLowerCase()) ? ` (${fuel.get((vName.get(v) ?? "").toLowerCase())})` : ""}`).join(", ") || "No vehicle"} · {r.rows.reduce((a, s) => a + s.weightLbs, 0)} lb{r.endMin !== null ? ` · done about ${clockText(r.endMin)}` : ""}</p>
              <ol className="space-y-2">
                {r.rows.map((s) => (
                  <li key={s.key} className={`rounded p-2 ${s.late ? "bg-[#FFE6E4]" : "bg-bg"}`}>
                    <b>{s.orderId ? <Link className="text-navy underline" href={`/admin/orders/${s.orderId}`}>{s.label}</Link> : s.label}</b>{s.locked ? " · Locked" : ""}
                    <span className="block text-xs">{s.address || "No address"} · {s.arrive !== null ? `arrive about ${clockText(s.arrive)}` : "no estimate"}{s.driveMin !== null ? ` (${s.driveMin} min drive)` : ""} · {s.minutes} min on site{s.windowTo !== null ? ` · arrive by ${clockText(s.windowTo)}` : ""}</span>
                    {splits.filter((x) => x.orderId === s.orderId && x.data.stop === s.stop).map((x) => <span key={x.id} className="block text-xs">Split: {String(x.data.note)}</span>)}
                    {s.stop !== "custom" ? (
                      <span className="mt-1 flex flex-wrap gap-2 text-xs">
                        <form action={lockAction}>{hid({ orderId: s.orderId, stop: s.stop, lock: s.locked ? "0" : "1" })}<button className="text-navy underline" type="submit">{s.locked ? "Unlock" : "Lock"}</button></form>
                        <form action={minutesAction} className="flex items-center gap-1">{hid({ orderId: s.orderId, stop: s.stop })}<input name="minutes" inputMode="numeric" aria-label="Minutes on site" defaultValue={s.minutes} className="input w-14 py-0 text-xs" /><button className="text-navy underline" type="submit">Minutes</button></form>
                        {!s.locked && <form action={unscheduleAction}>{hid({ orderId: s.orderId, stop: s.stop })}<button className="text-navy underline" type="submit">Take off Route</button></form>}
                        <form action={splitAction} className="flex items-center gap-1">{hid({ orderId: s.orderId, stop: s.stop })}<input name="note" aria-label="Split note" placeholder="Slide on Truck 2" className="input w-36 py-0 text-xs" /><button className="text-navy underline" type="submit">Split</button></form>
                      </span>
                    ) : (
                      <form action={removeCustomAction} className="text-xs">{hid({ id: s.customId ?? 0 })}<button className="text-navy underline" type="submit">Take Off</button></form>
                    )}
                  </li>
                ))}
              </ol>
              <form action={customStopAction} className="mt-3 flex flex-wrap items-end gap-1 text-xs">
                {hid({ driverId: d })}
                <label className="block"><span className="label">Extra Stop</span><input name="label" placeholder="Gas, Food, Reload at Warehouse" maxLength={60} className="input py-1 text-xs" /></label>
                <label className="block"><span className="label">Address</span><input name="address" maxLength={200} className="input py-1 text-xs" /></label>
                <label className="block w-16"><span className="label">Minutes</span><input name="minutes" inputMode="numeric" defaultValue="15" className="input py-1 text-xs" /></label>
                <button className="btn-ghost px-2 py-1 text-xs" type="submit">Add Stop</button>
              </form>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <form action={routeVehicleAction} className="flex items-center gap-1">{hid({ driverId: d })}<select name="vehicleId" aria-label="Vehicle" className="input py-0 text-xs">{vehicles.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select><button className="text-navy underline" type="submit">Move Route to Vehicle</button></form>
                <form action={unscheduleAction}>{hid({ driverId: d, route: "1" })}<button className="text-navy underline" type="submit">Take Whole Route Off</button></form>
                <a className="text-navy underline" href={`/admin/route-planner/packet?d=${day}&driver=${d}`}>Print Route Packet</a>
                {G.googleTimesOn(st) && <form action={googleCheckAction}>{hid({ driverId: d })}<button className="text-navy underline" type="submit" title={`Costs ${G.ROUTES_CHECK_COST}`}>Check with Google</button></form>}
              </div>
              {mapVia !== "grid" && (() => {
                const addrs = r.rows.map((s) => s.address);
                const src = mapVia === "embed" ? G.embedUrl(embedKey, addrs, stockAddr) : null;
                return src ? (
                  <iframe title={`Google map of the route for ${users.get(d) ?? "the driver"}`} src={src} className="mt-2 h-64 w-full rounded border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" data-route-embed />
                ) : (
                  <p className="mt-2 flex flex-wrap gap-2 text-xs" data-route-google-links>{G.routeLinks(addrs, stockAddr).map((l) => <a key={l.url} className="font-semibold text-navy underline" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}</p>
                );
              })()}
            </section>
          );
        })}
      </div>
      <section className="card p-4 text-sm" data-route-unscheduled>
        <h2 className="mb-2 text-lg font-extrabold">Stops With No Driver ({p.unscheduled.length})</h2>
        <ul>{p.unscheduled.map((s) => <li key={s.key}><Link className="text-navy underline" href={`/admin/orders/${s.orderId}`}>{s.label}</Link>, {s.address || "no address"}</li>)}{!p.unscheduled.length && <li className="text-muted">None.</li>}</ul>
        <p className="mt-2 text-muted">Give a driver on Deliveries. Shift messages to the crew are not sent from here (texts cost money; a question for Abraham).</p>
      </section>
    </div>
  );
}
