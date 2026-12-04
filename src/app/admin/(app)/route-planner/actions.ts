"use server";

import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { isDbId } from "@/lib/db-id";
import { isValidISO } from "@/lib/dates";
import { msgQuery } from "@/lib/url-message";

/** New plan routing (Dec 3, 2026): every action checks routePlannerOn; Owner or Secretary. Nothing is sent. */
async function start(fd: FormData) {
  const me = await requireStaff(["owner", "secretary"]);
  const lib = await import("@/lib/route-planner");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const day = String(fd.get("day") ?? "");
  const by: "time" | "distance" = fd.get("by") === "time" ? "time" : "distance";
  const back = `/admin/route-planner?${new URLSearchParams({ ...(isValidISO(day) ? { d: day } : {}), by }).toString()}`;
  if (!lib.routePlannerOn(st)) redirect(`${back}&${msgQuery("The Route Planner is turned off in Settings.", "rm")}`);
  if (!isValidISO(day)) redirect(`${back}&${msgQuery("Pick a day.", "rm")}`);
  const who = { userId: me.userId ?? null, role: me.role };
  const run = async (ok: string | ((r: unknown) => string), fn: () => Promise<unknown>) => {
    let m: string;
    try {
      const r = await fn();
      m = typeof ok === "string" ? ok : ok(r);
    } catch (e) {
      if (!(e instanceof lib.RouteError)) throw e;
      m = `Not saved: ${e.message}`;
    }
    redirect(`${back}&${msgQuery(m, "rm")}`);
  };
  return { lib, st, day, by, who, run };
}
const n = (fd: FormData, k: string) => {
  const v = Number(fd.get(k) || 0);
  return isDbId(v) ? v : 0;
};

/** A546 / A547 / A549: the one-click order for every driver (vehicles on the skip list keep their order). record: saveSetting deliveryStopOrder */
export async function optimizeAction(fd: FormData) {
  const { lib, st, day, by, who, run } = await start(fd);
  await run("The one-click order is saved as the stop order for this day.", async () => {
    const p = await lib.plan(day, st);
    const skip = lib.skippedVehicles(st);
    const { db, schema } = await import("@/lib/db");
    const names = new Map((await db.select({ id: schema.vehicles.id, name: schema.vehicles.name }).from(schema.vehicles)).map((v) => [v.id, v.name.toLowerCase()]));
    const keys: string[] = [];
    for (const [, r] of p.routes) {
      const list = r.rows;
      const skipIt = list.some((s) => s.vehicleId !== null && skip.has(names.get(s.vehicleId) ?? ""));
      keys.push(...(skipIt ? list : lib.optimize(list, p.start, by)).map((s) => s.key));
    }
    keys.push(...p.unscheduled.map((s) => s.key));
    await lib.saveOrder(day, keys, st, who);
  });
}
export async function lockAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  // record: setLock writes staff_entries "stop_lock" and auditLog route.stop_lock
  await run(fd.get("lock") === "1" ? "Stop locked." : "Stop unlocked.", () => lib.setLock(n(fd, "orderId"), String(fd.get("stop")), fd.get("lock") === "1", who));
}
export async function minutesAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  // record: setMinutes writes staff_entries "stop_minutes" and auditLog route.stop_minutes
  await run("Minutes on site saved.", () => lib.setMinutes(n(fd, "orderId"), String(fd.get("stop")), Number(fd.get("minutes") || 0), who));
}
export async function customStopAction(fd: FormData) {
  const { lib, day, who, run } = await start(fd);
  // record: addCustomStop writes staff_entries "custom_stop" and auditLog route.custom_stop
  await run("Stop added.", () => lib.addCustomStop(day, n(fd, "driverId"), String(fd.get("label") ?? ""), String(fd.get("address") ?? ""), Number(fd.get("minutes") || 0), who));
}
export async function removeCustomAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  // record: removeCustomStop marks the staff_entries row removed and writes auditLog route.custom_stop_removed
  await run("Stop taken off.", () => lib.removeCustomStop(n(fd, "id"), who));
}
export async function splitAction(fd: FormData) {
  const { lib, who, run } = await start(fd);
  // record: recordSplit writes staff_entries "stop_split" and auditLog route.stop_split
  await run("Split saved.", () => lib.recordSplit(n(fd, "orderId"), String(fd.get("stop")), String(fd.get("note") ?? ""), who));
}
export async function unscheduleAction(fd: FormData) {
  const { lib, st, day, who, run } = await start(fd);
  const stop = fd.get("stop") === "pickup" ? "pickup" : "delivery";
  // record: assignDriver writes auditLog order.{stop}_driver
  if (fd.get("route") === "1") await run((r) => `${r} stops taken off the route.`, () => lib.unscheduleRoute(day, n(fd, "driverId"), st, who));
  else await run("Stop taken off its driver.", () => lib.unscheduleStop(n(fd, "orderId"), stop, who));
}
export async function routeVehicleAction(fd: FormData) {
  const { lib, st, day, who, run } = await start(fd);
  // record: assignCrew writes auditLog order.{stop}_crew
  await run((r) => `${r} stops moved to the vehicle.`, () => lib.routeToVehicle(day, n(fd, "driverId"), n(fd, "vehicleId"), st, who));
}

/** Admin idea #6 (routeGoogleTimesOn, PAID, Off): one Google Routes request for one driver's route, on a press only. */
export async function googleCheckAction(fd: FormData) {
  const { lib, st, day, who, run } = await start(fd);
  const G = await import("@/lib/route-google");
  const driverId = n(fd, "driverId");
  await run((r) => String(r), async () => {
    if (!G.googleTimesOn(st)) return "The Google drive-time check is turned off in Settings.";
    const p = await lib.plan(day, st);
    const r = p.routes.get(driverId);
    if (!r) return "That driver has no route this day.";
    const stock = String(st.stockAddress ?? "").trim();
    const addrs = [...(stock ? [stock] : []), ...r.rows.map((s) => s.address ?? "").filter(Boolean), ...(stock ? [stock] : [])];
    try {
      const g = await G.googleRouteCheck(addrs, process.env.GOOGLE_MAPS_API_KEY);
      const { db, schema } = await import("@/lib/db");
      await db.insert(schema.auditLog).values({ userId: who.userId, action: "route.google_check", entityType: "route", entityId: `${day}-${driverId}`, after: { minutes: g.minutes, miles: g.miles, stops: addrs.length } });
      return `Google: about ${g.minutes} minutes of driving and ${g.miles} miles for this route (estimate here: ${r.miles} miles).`;
    } catch (e) {
      if (e instanceof G.GoogleRouteError) return `Not checked: ${e.message}`;
      throw e;
    }
  });
}
