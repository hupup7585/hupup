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
  if (s.weatherAlertsOn !== true) return null;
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
