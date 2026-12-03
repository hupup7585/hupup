import { and, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O52 (Phase 1; Complete Rental System p12 "weather alerts for event days"): the free National Weather Service alerts
 * for the business area (api.weather.gov, no key, no cost). When a serious alert overlaps a day with bookings in the
 * next 3 days, the Owner gets one email per alert (setting "weatherAlertsOn", off = today). Customers are never told
 * anything by this; what to do is the Owner's decision.
 */
const LIVE = ["HOLD", "PENDING_PAYMENT", "CONFIRMED", "ON_HOLD", "NEEDS_ATTENTION"] as const;
const SERIOUS = new Set(["Severe", "Extreme"]);
export type WeatherAlert = { id: string; event: string; severity: string; headline: string; onset: string | null; ends: string | null };

export async function fetchAlerts(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<WeatherAlert[]> {
  const r = await fetcher(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, {
    headers: { Accept: "application/geo+json", "User-Agent": "rental-weather-check" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Weather service ${r.status}`);
  const j = (await r.json()) as { features?: { id?: string; properties?: Record<string, unknown> }[] };
  return (j.features ?? []).map((f) => {
    const p = f.properties ?? {};
    return { id: String(p.id ?? f.id ?? ""), event: String(p.event ?? ""), severity: String(p.severity ?? ""), headline: String(p.headline ?? p.event ?? ""), onset: (p.onset ?? p.effective ?? null) as string | null, ends: (p.ends ?? p.expires ?? null) as string | null };
  });
}

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Days (YYYY-MM-DD, Eastern) an alert covers, limited to the next N days (weatherAlertDays, 3 by default). */
export function alertDays(a: WeatherAlert, now = new Date(), ahead = 3): string[] {
  const start = a.onset ? new Date(a.onset) : now;
  const end = a.ends ? new Date(a.ends) : new Date(now.getTime() + 24 * 3600_000);
  const out: string[] = [];
  for (let k = 0; k <= ahead; k++) {
    const d = new Date(now.getTime() + k * 86_400_000);
    const dk = day(d);
    if (dk >= day(start) && dk <= day(end)) out.push(dk);
  }
  return out;
}

export async function runWeatherAlerts(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<{ checked: number; emailed: number } | null> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  if (s.weatherAlertsOn !== true || s.pauseWeather === true) return null; // CR-B19: pauseWeather
  const now = deps.now ?? new Date();
  const lat = Number(s.calendarLatitude), lon = Number(s.calendarLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const alerts = (await fetchAlerts(lat, lon, deps.fetcher)).filter((a) => a.id && SERIOUS.has(a.severity));
  let emailed = 0;
  for (const a of alerts) {
    const days = alertDays(a, now, Math.min(7, Math.max(1, Math.floor(Number(s.weatherAlertDays)) || 3)));
    if (!days.length) continue;
    const booked = await db
      .select({ d: schema.orders.eventDate, n: sql<number>`count(*)::int` })
      .from(schema.orders)
      .where(and(gte(schema.orders.eventDate, days[0]), lte(schema.orders.eventDate, days[days.length - 1]), inArray(schema.orders.status, [...LIVE])))
      .groupBy(schema.orders.eventDate);
    if (!booked.length) continue;
    // once per alert
    // audit Dec 3, 2026: an alert whose email failed is marked "failed" and claimed again by the next run
    const key = `weatherAlert:${a.id.slice(-120)}`;
    const claimed = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, to_jsonb(${now.toISOString()}::text), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE app_settings.value = to_jsonb('failed'::text) RETURNING key`);
    if (!claimed.rows.length) continue;
    const { sendEmail } = await import("@/lib/notify");
    const { config } = await import("@/lib/config");
    const list = booked.map((b) => `${b.d}: ${b.n} booking${b.n === 1 ? "" : "s"}`).join("\n");
    const r = await sendEmail(config.adminEmail(), `Hup Up Attractions: weather alert (${a.event}) on booked days`, `${a.headline}\n\nBooked days it covers:\n${list}\n\nThis is the National Weather Service alert for the business area. Nothing was sent to customers.\n${config.baseUrl()}/admin/orders`, [], { kind: "auto" });
    if (r.sent) emailed++;
    else await db.execute(sql`UPDATE app_settings SET value = to_jsonb('failed'::text), updated_at = now() WHERE key = ${key}`);
  }
  return { checked: alerts.length, emailed };
}

/**
 * Plan O52 wind (Dec 3, 2026; checklist "wind alerts, e.g. 15 mph"): the free hourly forecast (api.weather.gov). When
 * the wind or its gusts on a booked day reach weatherWindMph (blank = no wind alert, as today; Abraham: 15, 20 or his
 * own number?), the Owner gets one email per day. Staff only: nothing is sent to customers, nothing is canceled.
 */
export function windMphOf(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 5 && n <= 80 ? n : null;
}
export const checkWindMph = (v: string) => (!v.trim() || windMphOf(v) !== null ? null : "Write a whole number of miles per hour from 5 to 80, or leave it blank (no wind alert).");

/** The highest number in "10 to 15 mph" / "20 mph" (0 when none). */
export const mphIn = (t: unknown) => Math.max(0, ...[...String(t ?? "").matchAll(/\d+/g)].map((m) => Number(m[0])));

/** Gusts come as "25 mph" or as { unitCode: "wmoUnit:km_h-1", value: 40 }. */
function gustMph(g: unknown): number {
  if (g && typeof g === "object") {
    const v = Number((g as { value?: unknown }).value);
    if (!Number.isFinite(v)) return 0;
    return String((g as { unitCode?: unknown }).unitCode ?? "").includes("km_h") ? Math.round(v * 0.621371) : Math.round(v);
  }
  return mphIn(g);
}

export type WindHour = { day: string; mph: number };
export async function fetchWind(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<WindHour[]> {
  const get = async (url: string) => {
    const r = await fetcher(url, { headers: { Accept: "application/geo+json", "User-Agent": "rental-weather-check" }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`Weather service ${r.status}`);
    return (await r.json()) as { properties?: Record<string, unknown> };
  };
  const point = await get(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const url = String(point.properties?.forecastHourly ?? "");
  if (!url.startsWith("https://api.weather.gov/")) throw new Error("Weather service: no hourly forecast for this place");
  const periods = ((await get(url)).properties?.periods ?? []) as { startTime?: string; windSpeed?: string; windGust?: unknown }[];
  return periods
    .filter((p) => p.startTime)
    .map((p) => ({ day: day(new Date(p.startTime!)), mph: Math.max(mphIn(p.windSpeed), gustMph(p.windGust)) }));
}

export async function runWindAlerts(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<{ days: number; emailed: number } | null> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  const limit = windMphOf(s.weatherWindMph);
  if (s.weatherAlertsOn !== true || limit === null || s.pauseWeather === true) return null; // CR-B19: pauseWeather
  const now = deps.now ?? new Date();
  const lat = Number(s.calendarLatitude), lon = Number(s.calendarLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const ahead = Math.min(7, Math.max(1, Math.floor(Number(s.weatherAlertDays)) || 3));
  const days = Array.from({ length: ahead + 1 }, (_, k) => day(new Date(now.getTime() + k * 86_400_000)));
  const windy = new Map<string, number>();
  for (const h of await fetchWind(lat, lon, deps.fetcher)) if (days.includes(h.day) && h.mph >= limit) windy.set(h.day, Math.max(windy.get(h.day) ?? 0, h.mph));
  let emailed = 0;
  for (const [d, mph] of [...windy].sort()) {
    const [b] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(and(gte(schema.orders.eventDate, d), lte(schema.orders.eventDate, d), inArray(schema.orders.status, [...LIVE])));
    if (!b?.n) continue;
    const key = `windAlert:${d}`; // once per day (a failed email is tried again, as above)
    const claimed = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, to_jsonb(${now.toISOString()}::text), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE app_settings.value = to_jsonb('failed'::text) RETURNING key`);
    if (!claimed.rows.length) continue;
    const { sendEmail } = await import("@/lib/notify");
    const { config } = await import("@/lib/config");
    const r = await sendEmail(config.adminEmail(), `Hup Up Attractions: wind up to ${mph} mph on a booked day (${d})`, `The National Weather Service forecast shows wind or gusts up to ${mph} mph on ${d} (your alert is set at ${limit} mph). ${b.n} booking${b.n === 1 ? "" : "s"} that day.\n\nNothing was sent to customers and nothing was changed.\n${config.baseUrl()}/admin/orders`, [], { kind: "auto" });
    if (r.sent) emailed++;
    else await db.execute(sql`UPDATE app_settings SET value = to_jsonb('failed'::text), updated_at = now() WHERE key = ${key}`);
  }
  return { days: windy.size, emailed };
}
