import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, spokenLongDate, todayISO } from "@/lib/dates";

/**
 * W5 (Abraham, Dec 4, 2026, 11:00 AM): the rain alert the day before. Switch "rainAlert", Off (today: nothing).
 * On: the day before each booked event, the free National Weather Service forecast (api.weather.gov, no key, no cost)
 * is checked for the delivery address (placed on the map by the free services only: Census, then OpenStreetMap; the
 * business area when the house cannot be placed). When the chance of rain that day reaches rainAlertPercent (60 to
 * start), staff see the alert on the dashboard, and, with "rainAlertCustomer" on, the customer gets one text and/or
 * email with the Owner's own words (rainAlertWords; a draft is never sent) asking them to reply or call to move the date
 * or keep it. Rescheduling is done by staff, by the same rules as any date change: nothing is charged or refunded by
 * itself, and a price difference goes to the Owner. A self-service reschedule link is NOT built (needs Abraham's
 * approval: no customer self-service booking). Order-text consent only (STOP always wins); never on Shabbos or Yom Tov:
 * when tomorrow is Shabbos or Yom Tov, the day after is checked too, so a Sunday event is warned on Friday.
 */
export const DRAFT_RAIN_WORDS =
  "Hup Up Attractions: the forecast for your event on {date} shows a {chance}% chance of rain. Would you like to keep your date or move it to another free date? Please reply to this text or call us at {phone}.";
const LIVE = ["CONFIRMED", "PENDING_PAYMENT", "NEEDS_ATTENTION", "ON_HOLD"] as const;
export const RAIN_ALERT_ACTION = "rain.alert";

const int = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
};
export const checkRainPercent = (v: string) => (/^\d+$/.test(v.trim()) && Number(v) >= 10 && Number(v) <= 100 ? null : "Write a whole number from 10 to 100.");
export function checkRainWords(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (t.length > 320) return "Up to 320 characters (two texts).";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\{(?!date\}|chance\}|phone\})[^}]*\}/.test(t)) return "Only {date}, {chance} and {phone} can be filled in.";
  return null;
}

export function rainRules(s: Record<string, unknown>) {
  const words = String(s.rainAlertWords ?? "").trim();
  const ch = s.rainAlertChannel;
  return {
    on: s.rainAlert === true,
    percent: int(s.rainAlertPercent, 60, 10, 100),
    customer: s.rainAlertCustomer === true && Boolean(words) && !checkRainWords(words),
    words: words || null,
    channel: (ch === "email" || ch === "both" ? ch : "text") as "text" | "email" | "both",
  };
}

/** The Owner's words filled in: the date read like "Sunday, December sixth". */
export const fillRainWords = (words: string, dateISO: string, chance: number, phone: string) =>
  words.replace(/\{date\}/g, spokenLongDate(dateISO)).replace(/\{chance\}/g, String(chance)).replace(/\{phone\}/g, phone);

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** The highest chance of rain (percent) in the forecast periods that start on that day. null = no forecast for it. */
export async function rainChance(lat: number, lon: number, dateISO: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  const get = async (url: string) => {
    const r = await fetcher(url, { headers: { Accept: "application/geo+json", "User-Agent": "rental-weather-check" }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`Weather service ${r.status}`);
    return (await r.json()) as { properties?: Record<string, unknown> };
  };
  const point = await get(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const url = String(point.properties?.forecast ?? "");
  if (!url.startsWith("https://api.weather.gov/")) throw new Error("Weather service: no forecast for this place");
  const periods = ((await get(url)).properties?.periods ?? []) as { startTime?: string; probabilityOfPrecipitation?: { value?: number | null } }[];
  const vals = periods.filter((p) => p.startTime && day(new Date(p.startTime)) === dateISO).map((p) => Number(p.probabilityOfPrecipitation?.value ?? 0));
  return vals.length ? Math.max(0, ...vals.filter(Number.isFinite)) : null;
}

/** Which event days to check today: tomorrow, and the day after when tomorrow is Shabbos or Yom Tov. */
export async function rainDays(now: Date, s: Record<string, unknown>): Promise<string[]> {
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const tomorrow = addDays(todayISO(now), 1);
  const out = [tomorrow];
  if (bookingLock(new Date(`${tomorrow}T17:00:00Z`), s as never).locked) out.push(addDays(tomorrow, 1));
  return out;
}

async function hasOrderTextConsent(phone: string | null): Promise<boolean> {
  if (!phone) return false;
  const c = await import("@/lib/sms-consent");
  if (await c.orderTextsStopped(db, phone)) return false;
  return (await c.consentState(phone)).transactional?.action === "opt_in";
}

export type RainRun = { skipped?: string; checked: number; alerts: number; told: number };

export async function runRainAlerts(deps: { fetcher?: typeof fetch; now?: Date } = {}): Promise<RainRun> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const r = rainRules(s);
  if (!r.on || s.pauseWeather === true) return { skipped: "switch off", checked: 0, alerts: 0, told: 0 };
  const now = deps.now ?? new Date();
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, s as never).locked) return { skipped: "Shabbos or Yom Tov", checked: 0, alerts: 0, told: 0 };
  const days = await rainDays(now, s);
  const O = schema.orders;
  const orders = await db.select().from(O).where(and(inArray(O.eventDate, days), inArray(O.status, [...LIVE] as never)));
  const { geocode } = await import("@/lib/delivery-areas");
  const { PUBLIC_PHONE_DISPLAY } = await import("@/lib/config");
  const notify = await import("@/lib/notify");
  const homeLat = Number(s.calendarLatitude), homeLon = Number(s.calendarLongitude);
  const memo = new Map<string, number | null>();
  let checked = 0, alerts = 0, told = 0;
  for (const o of orders) {
    // once per order and event day
    const [seen] = (await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${RAIN_ALERT_ACTION} AND entity_type = 'order' AND entity_id = ${String(o.id)} AND after->>'date' = ${String(o.eventDate)} LIMIT 1`)).rows;
    if (seen) continue;
    checked++;
    let lat = homeLat, lon = homeLon;
    if (o.deliveryAddress) {
      const hit = await geocode(o.deliveryAddress, deps.fetcher, { google: false }).catch(() => null); // free services only
      if (hit) ({ lat, lng: lon } = hit);
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const key = `${lat.toFixed(2)},${lon.toFixed(2)},${o.eventDate}`;
    if (!memo.has(key)) memo.set(key, await rainChance(lat, lon, String(o.eventDate), deps.fetcher).catch(() => null));
    const chance = memo.get(key);
    if (chance == null || chance < r.percent) continue;
    alerts++;
    let sentTo: string | null = null;
    if (r.customer && r.words) {
      const body = fillRainWords(r.words, String(o.eventDate), chance, PUBLIC_PHONE_DISPLAY);
      const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
      const phone = o.textPhone ?? c?.phone ?? null;
      if (await hasOrderTextConsent(phone)) {
        if (r.channel !== "email" && phone) {
          const t = await notify.sendSms(phone, body, { kind: "transactional", event: "rain_alert", orderId: o.id, customerId: o.customerId ?? undefined });
          if (t.sent || t.blocked === "quiet_hours") sentTo = "text";
        }
        if (r.channel !== "text" && c?.email && (await notify.sendEmail(c.email, "Hup Up Attractions: rain in the forecast", body)).sent) sentTo = sentTo ? "both" : "email";
      }
    }
    if (sentTo) told++;
    await db.insert(schema.auditLog).values({ userId: null, action: RAIN_ALERT_ACTION, entityType: "order", entityId: String(o.id), after: { date: o.eventDate, chance, percent: r.percent, told: sentTo } });
  }
  return { checked, alerts, told };
}

/** The dashboard list: rain alerts for events from today on (staff only). */
export async function rainAlertsAhead(now = new Date()): Promise<{ orderId: number; date: string; chance: number; told: string | null }[]> {
  const today = todayISO(now);
  const rows = (await db.execute(sql`SELECT entity_id, after FROM audit_log WHERE action = ${RAIN_ALERT_ACTION} AND entity_type = 'order' AND after->>'date' >= ${today} ORDER BY after->>'date', entity_id LIMIT 50`)).rows as { entity_id: string; after: { date: string; chance: number; told: string | null } }[];
  return rows.map((x) => ({ orderId: Number(x.entity_id), date: x.after.date, chance: Number(x.after.chance), told: x.after.told ?? null }));
}
