/**
 * Google Calendar sync (CR-B133, A786, A787, A788; msg-other, Dec 3, 2026). Behind calendarSyncOn (Off by default).
 * - Company calendar (A786): every live order's delivery and pickup as events on the calendar in calendarCompanyId.
 * - Per staff (A787, calendarStaffOn, Off): the assigned driver's stops also go to that person's own Google calendar
 *   (the Google email on their staff record, which they share with the service account).
 * - Updates and cancels: a changed order updates its events; a cancelled or excluded order's events are removed.
 * - One order left out (A788): the Owner lists order numbers on Admin > Calendar Sync; their events are removed and
 *   never added again until taken off the list.
 * Free: the Google Calendar API costs nothing. It needs a Google service account key in the environment variable
 * GOOGLE_CALENDAR_SA_JSON (set up by the Owner; free); without it the job only reports "not set up". No customer
 * phone or email goes to Google: the event has the order number, the stop, the time and the delivery address.
 * Run by the 3-hourly job "Google Calendar sync"; only changed orders are sent (a fingerprint per event is kept).
 */
import { createHash, createSign } from "node:crypto";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";
import { orderNumber } from "@/lib/order-number";
import { getSettings } from "@/lib/settings";
import { minutesOf } from "@/lib/clock-time";

export const EXCLUDED_KEY = "calendar_excluded_orders";
export const STATE_KEY = "calendar_sync_state";
const LIVE = ["CONFIRMED", "DELIVERED", "PICKED_UP", "HOLD", "PENDING_PAYMENT"];
const DAYS_BACK = 2;
const DAYS_AHEAD = 90; // default; the Owner's calendarDaysAhead (7 to 365) wins
export const daysAheadOf = (v: unknown) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 7 && n <= 365 ? n : DAYS_AHEAD;
};

type Fetch = typeof fetch;
export type CalEvent = { calendarId: string; eventId: string; body: Record<string, unknown> };
type OrderRow = { id: number; status: string; eventDate: string; pickupDate: string; deliveryAddress: string | null; deliveryTime: string | null; deliveryDriverId: number | null; pickupDriverId: number | null };

/** A Google event id: letters a to v and digits only (base32hex), unique per calendar, order and stop. */
export const eventId = (orderId: number, stop: "d" | "p", calendarId: string) => `hu${orderId}${stop}${createHash("sha1").update(calendarId).digest("hex").slice(0, 8)}`;

// audit (Dec 4, 2026): from 23:00 on, the event ends at 23:59 (it used to end at its own start time)
const plusHour = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

/** The events for one order on one calendar (delivery and pickup). Timed when a delivery time is set, else all day. */
export function eventsFor(o: OrderRow, calendarId: string, stops: ("d" | "p")[] = ["d", "p"]): CalEvent[] {
  const num = orderNumber(o.id);
  const out: CalEvent[] = [];
  const where = o.deliveryAddress ?? "";
  for (const s of stops) {
    const day = s === "d" ? o.eventDate : o.pickupDate;
    // audit (Dec 3, 2026): a typed time like "9:00 AM" or "2pm" is read too (was only "10:00"); unreadable = all day
    const mins = s === "d" ? minutesOf(o.deliveryTime) : 24 * 60;
    const t = mins < 24 * 60 ? `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}` : null;
    const when = t ? { start: { dateTime: `${day}T${t}:00`, timeZone: "America/New_York" }, end: { dateTime: `${day}T${plusHour(t)}:00`, timeZone: "America/New_York" } } : { start: { date: day }, end: { date: addDays(day, 1) } };
    out.push({ calendarId, eventId: eventId(o.id, s, calendarId), body: { summary: `${s === "d" ? "Delivery" : "Pickup"}: order #${num}`, location: where, description: `Hup Up Attractions order #${num} (${o.status.toLowerCase().replace(/_/g, " ")}). Details in Admin.`, ...when } });
  }
  return out;
}

export const fingerprint = (e: CalEvent) => createHash("sha1").update(JSON.stringify(e.body)).digest("hex").slice(0, 16);

async function readKey<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  return (row?.value as T) ?? fallback;
}
async function writeKey(key: string, value: unknown, userId: number | null = null) {
  await db.insert(schema.appSettings).values({ key, value, updatedBy: userId }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date(), updatedBy: userId } });
}

export async function excludedOrders(): Promise<number[]> {
  const v = await readKey<unknown>(EXCLUDED_KEY, []);
  return Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : [];
}

/** A788: leave one order out of the calendar, or put it back. Writes the Activity log. */
export async function setExcluded(orderId: number, excluded: boolean, by: { userId: number | null }) {
  const list = new Set(await excludedOrders());
  if (excluded) list.add(orderId);
  else list.delete(orderId);
  await writeKey(EXCLUDED_KEY, [...list].sort((a, b) => a - b), by.userId);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: excluded ? "calendar.excluded" : "calendar.included", entityType: "order", entityId: String(orderId) });
}

/** A Google access token from the service account key (signed here with node:crypto; no package). */
export async function accessToken(saJson: string, fetcher: Fetch = fetch, now = new Date()): Promise<string> {
  const sa = JSON.parse(saJson) as { client_email: string; private_key: string; token_uri?: string };
  const b64 = (x: unknown) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
  const iat = Math.floor(now.getTime() / 1000);
  const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud, iat, exp: iat + 3600 })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  const r = await fetcher(aud, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }) });
  if (!r.ok) throw new Error(`Google sign-in failed (${r.status})`);
  return ((await r.json()) as { access_token: string }).access_token;
}

const API = "https://www.googleapis.com/calendar/v3/calendars";

async function put(e: CalEvent, token: string, fetcher: Fetch) {
  const url = `${API}/${encodeURIComponent(e.calendarId)}/events/${e.eventId}`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  let r = await fetcher(url, { method: "PUT", headers: h, body: JSON.stringify(e.body) });
  if (r.status === 404) r = await fetcher(`${API}/${encodeURIComponent(e.calendarId)}/events`, { method: "POST", headers: h, body: JSON.stringify({ id: e.eventId, ...e.body }) });
  if (!r.ok) throw new Error(`Google Calendar answered ${r.status}`);
}

async function remove(calendarId: string, id: string, token: string, fetcher: Fetch) {
  const r = await fetcher(`${API}/${encodeURIComponent(calendarId)}/events/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar answered ${r.status}`);
}

type State = Record<string, { cal: string; fp: string }>; // key = event id

export type SyncRun = { skipped?: string; put: number; removed: number; failed: number };

export async function runCalendarSync(opts: { now?: Date; fetcher?: Fetch; saJson?: string } = {}): Promise<SyncRun> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.calendarSyncOn !== true) return { skipped: "switch off", put: 0, removed: 0, failed: 0 };
  if (st.pauseCalendarSync === true) return { skipped: "paused (All Settings)", put: 0, removed: 0, failed: 0 }; // CR-B19
  const company = String(st.calendarCompanyId ?? "").trim();
  const sa = opts.saJson ?? process.env.GOOGLE_CALENDAR_SA_JSON ?? "";
  if (!company || !sa) return { skipped: "not set up (calendar id or service account key missing)", put: 0, removed: 0, failed: 0 };
  const fetcher = opts.fetcher ?? fetch;
  const now = opts.now ?? new Date();
  const today = todayISO(now);
  const O = schema.orders;
  const orders = (await db.select({ id: O.id, status: O.status, eventDate: O.eventDate, pickupDate: O.pickupDate, deliveryAddress: O.deliveryAddress, deliveryTime: O.deliveryTime, deliveryDriverId: O.deliveryDriverId, pickupDriverId: O.pickupDriverId }).from(O).where(and(gte(O.eventDate, addDays(today, -DAYS_BACK)), lte(O.eventDate, addDays(today, daysAheadOf(st.calendarDaysAhead)))))) as OrderRow[];
  const excluded = new Set(await excludedOrders());
  // A787: each driver's own calendar = the Google email on the staff record
  const staffCal = new Map<number, string>();
  if (st.calendarStaffOn === true) {
    const ids = [...new Set(orders.flatMap((o) => [o.deliveryDriverId, o.pickupDriverId]).filter((x): x is number => !!x))];
    if (ids.length) for (const u of await db.select({ id: schema.adminUsers.id, g: schema.adminUsers.googleEmail, active: schema.adminUsers.active }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, ids))) if (u.active && u.g?.trim()) staffCal.set(u.id, u.g.trim());
  }
  const want = new Map<string, CalEvent>();
  for (const o of orders) {
    if (!LIVE.includes(o.status) || excluded.has(o.id)) continue;
    for (const e of eventsFor(o, company)) want.set(e.eventId, e);
    const d = o.deliveryDriverId ? staffCal.get(o.deliveryDriverId) : undefined;
    const p = o.pickupDriverId ? staffCal.get(o.pickupDriverId) : undefined;
    if (d) for (const e of eventsFor(o, d, ["d"])) want.set(e.eventId, e);
    if (p) for (const e of eventsFor(o, p, ["p"])) want.set(e.eventId, e);
  }
  const state = await readKey<State>(STATE_KEY, {});
  const inWindow = new Set(orders.map((o) => o.id));
  const run: SyncRun = { put: 0, removed: 0, failed: 0 };
  let token: string;
  try {
    token = await accessToken(sa, fetcher, now);
  } catch (e) {
    await (await import("@/lib/error-log")).logProblem("Google Calendar sync", (e as Error).message).catch(() => null);
    return { skipped: "Google sign-in failed", put: 0, removed: 0, failed: 1 };
  }
  for (const [id, e] of want) {
    const fp = fingerprint(e);
    if (state[id]?.fp === fp) continue;
    try {
      await put(e, token, fetcher);
      state[id] = { cal: e.calendarId, fp };
      run.put++;
    } catch {
      run.failed++;
    }
  }
  // audit (Dec 4, 2026): an order moved more than calendarDaysAhead days out (or cancelled while out of the window) loses its
  // old event; only an order that is simply past keeps its event
  const outIds = [...new Set(Object.keys(state).map((id) => Number(/^hu(\d+)[dp]/.exec(id)?.[1])).filter((n) => Number.isInteger(n) && !inWindow.has(n)))];
  const pastKept = new Set<number>();
  if (outIds.length) for (const o of await db.select({ id: O.id, status: O.status, eventDate: O.eventDate }).from(O).where(inArray(O.id, outIds))) if (o.eventDate < addDays(today, -DAYS_BACK) && LIVE.includes(o.status)) pastKept.add(o.id);
  for (const [id, s] of Object.entries(state)) {
    if (want.has(id)) continue;
    const orderId = Number(/^hu(\d+)[dp]/.exec(id)?.[1]);
    // an order that is simply past keeps its event; a cancelled, excluded, reassigned or far-moved one loses it
    if (!inWindow.has(orderId) && !excluded.has(orderId) && pastKept.has(orderId)) {
      delete state[id];
      continue;
    }
    try {
      await remove(s.cal, id, token, fetcher);
      delete state[id];
      run.removed++;
    } catch {
      run.failed++;
    }
  }
  await writeKey(STATE_KEY, state);
  if (run.failed) await (await import("@/lib/error-log")).logProblem("Google Calendar sync", `${run.failed} event(s) could not be sent; tried again in the next run.`).catch(() => null);
  return run;
}
