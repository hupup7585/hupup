import { beforeEach, describe, expect, it, vi } from "vitest";

/* Plan O52 wind (Dec 3, 2026): wind or gusts on a booked day at or over the Admin speed email the Owner once a day. */
const h = vi.hoisted(() => ({ emails: [] as string[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.fail ? { sent: false } : (h.emails.push(subject), { sent: true })) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { mphIn, runWindAlerts, windMphOf } from "@/lib/weather-alerts";

const now = new Date("2026-12-08T15:00:00Z"); // Tue Dec 8
const feed = (periods: { startTime: string; windSpeed: string; windGust?: unknown }[]) =>
  (async (url: string) =>
    new Response(JSON.stringify(String(url).includes("/points/") ? { properties: { forecastHourly: "https://api.weather.gov/gridpoints/OKX/1,1/forecast/hourly" } } : { properties: { periods } }), { status: 200 })) as unknown as typeof fetch;
const windy = feed([
  { startTime: "2026-12-09T15:00:00-05:00", windSpeed: "10 to 15 mph", windGust: { unitCode: "wmoUnit:km_h-1", value: 40 } }, // gusts 25 mph
  { startTime: "2026-12-10T15:00:00-05:00", windSpeed: "5 mph" },
]);
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());

beforeEach(() => {
  h.emails = [];
  h.fail = false;
});

describe("plan O52: wind alerts", () => {
  it("blank by default (no wind alert); 5 to 80 mph in Admin", async () => {
    expect(SETTING_DEFAULTS.weatherWindMph).toBe("");
    const def = configDef("weatherWindMph")!;
    expect(validateConfig(def, "15").ok).toBe(true);
    expect(validateConfig(def, "").ok).toBe(true);
    expect(validateConfig(def, "3").ok).toBe(false);
    expect([windMphOf(""), windMphOf("20"), mphIn("10 to 15 mph")]).toEqual([null, 20, 15]);
    await set("weatherAlertsOn", true);
    expect(await runWindAlerts({ fetcher: windy, now })).toBeNull();
  });
  it("a booked windy day emails once; a calm or unbooked day does not; a failed email is tried again", async () => {
    await set("weatherWindMph", "20");
    await set("calendarLatitude", "41.34");
    await set("calendarLongitude", "-74.17");
    expect(await runWindAlerts({ fetcher: windy, now })).toEqual({ days: 1, emailed: 0 }); // nothing booked yet
    const [c] = await db.insert(schema.customers).values({ name: "T", phone: "+18455550100" }).returning();
    await db.insert(schema.orders).values({ customerId: c.id, eventDate: "2026-12-09", pickupDate: "2026-12-10", status: "CONFIRMED", channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0 } as never);
    await db.insert(schema.orders).values({ customerId: c.id, eventDate: "2026-12-10", pickupDate: "2026-12-11", status: "CONFIRMED", channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0 } as never);
    h.fail = true;
    expect(await runWindAlerts({ fetcher: windy, now })).toEqual({ days: 1, emailed: 0 });
    h.fail = false;
    expect(await runWindAlerts({ fetcher: windy, now })).toEqual({ days: 1, emailed: 1 });
    expect(h.emails).toEqual(["Hup Up Attractions: wind up to 25 mph on a booked day (2026-12-09)"]);
    expect(await runWindAlerts({ fetcher: windy, now })).toEqual({ days: 1, emailed: 0 });
  });
});
