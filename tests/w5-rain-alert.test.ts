import { beforeAll, describe, expect, it, vi } from "vitest";

/* W5 (Abraham, Dec 4, 2026): the rain alert the day before. Switch rainAlert, Off (nothing runs). Free NWS forecast;
   staff see it on the dashboard; the customer is told only with rainAlertCustomer on AND the Owner's own words (a draft
   is never sent), with order-text consent. Never on Shabbos; Friday also checks Sunday. Nothing charged or moved.
   In-memory database; no network (a fake forecast); nothing is sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sms: [] as string[], consent: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, calendarLatitude: "41.34", calendarLongitude: "-74.17", ...h.s }) };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), geocode: async (_a: string, _f: unknown, o: { google?: boolean }) => (o.google === false ? { lat: 41.35, lng: -74.18, source: "census" } : null) }));
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<typeof import("@/lib/sms-consent")>()), orderTextsStopped: async () => !h.consent, consentState: async () => ({ transactional: { action: h.consent ? "opt_in" : "opt_out" } }) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (_to: string, body: string) => (h.sms.push(body), { sent: true }),
  sendEmail: async () => ({ sent: true }),
}));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { DRAFT_RAIN_WORDS, checkRainWords, fillRainWords, rainAlertsAhead, rainChance, rainDays, rainRules, runRainAlerts } from "@/lib/rain-alert";

const forecast = (byDay: Record<string, number>) =>
  (async (url: string) => {
    const body = String(url).includes("/points/")
      ? { properties: { forecast: "https://api.weather.gov/gridpoints/OKX/1,1/forecast" } }
      : { properties: { periods: Object.entries(byDay).flatMap(([d, p]) => [{ startTime: `${d}T06:00:00-05:00`, probabilityOfPrecipitation: { value: p } }, { startTime: `${d}T18:00:00-05:00`, probabilityOfPrecipitation: { value: 10 } }]) } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;

const thu = new Date("2026-12-03T17:00:00Z"); // Thursday: checks Friday
const fri = new Date("2026-12-04T17:00:00Z"); // Friday: tomorrow is Shabbos, so Sunday too
const sat = new Date("2026-12-05T17:00:00Z");
let ids: number[] = [];
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550142", name: "Test" }).returning();
  for (const d of ["2026-12-04", "2026-12-06", "2026-12-07", "2026-12-08"]) {
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: d, pickupDate: d, status: "CONFIRMED", deliveryAddress: "1 Test St, Monroe NY" } as never).returning();
    ids.push(o.id);
  }
});

describe("W5: rain alert the day before", () => {
  it("Off to start, 60% level, customer not told, words empty", () => {
    expect(SETTING_DEFAULTS.rainAlert).toBe(false);
    expect(String(SETTING_DEFAULTS.rainAlertPercent)).toBe("60");
    expect(SETTING_DEFAULTS.rainAlertCustomer).toBe(false);
    expect(SETTING_DEFAULTS.rainAlertWords).toBe("");
    expect(rainRules({})).toMatchObject({ on: false, percent: 60, customer: false, channel: "text" });
    // the customer is told only with both the switch and the Owner's words
    expect(rainRules({ rainAlertCustomer: true }).customer).toBe(false);
    expect(rainRules({ rainAlertCustomer: true, rainAlertWords: "Rain on {date}." }).customer).toBe(true);
    expect(rainRules({ rainAlertPercent: "5" }).percent).toBe(60);
    expect(rainRules({ rainAlertChannel: "both" }).channel).toBe("both");
  });

  it("the words: date read like Sunday, December sixth; only known fill-ins", () => {
    expect(fillRainWords(DRAFT_RAIN_WORDS, "2026-12-06", 70, "(845) 777-7585")).toContain("Sunday, December sixth shows a 70% chance");
    expect(checkRainWords(DRAFT_RAIN_WORDS)).toBeNull();
    expect(checkRainWords("Rain {name}")).toMatch(/Only \{date\}/);
    expect(checkRainWords("x".repeat(321))).toMatch(/320/);
    expect(DRAFT_RAIN_WORDS).not.toMatch(/n't|'re|'ll|Oops/);
  });

  it("the forecast: the highest chance among that day's periods", async () => {
    expect(await rainChance(41.3, -74.1, "2026-12-06", forecast({ "2026-12-06": 80 }))).toBe(80);
    expect(await rainChance(41.3, -74.1, "2026-12-09", forecast({ "2026-12-06": 80 }))).toBeNull();
  });

  it("Friday also checks Sunday (tomorrow is Shabbos); a weekday checks tomorrow only", async () => {
    expect(await rainDays(thu, SETTING_DEFAULTS as never)).toEqual(["2026-12-04"]);
    expect(await rainDays(fri, SETTING_DEFAULTS as never)).toEqual(["2026-12-05", "2026-12-06"]);
  });

  it("Off: nothing runs; Shabbos: nothing runs", async () => {
    h.s = {};
    expect((await runRainAlerts({ fetcher: forecast({ "2026-12-04": 90 }), now: thu })).skipped).toBe("switch off");
    h.s = { rainAlert: true };
    expect((await runRainAlerts({ fetcher: forecast({ "2026-12-06": 90 }), now: sat })).skipped).toBe("Shabbos or Yom Tov");
  });

  it("On, staff only: under the level nothing; over it the dashboard shows it once; no text", async () => {
    h.s = { rainAlert: true };
    expect(await runRainAlerts({ fetcher: forecast({ "2026-12-04": 40 }), now: thu })).toMatchObject({ checked: 1, alerts: 0, told: 0 });
    const r = await runRainAlerts({ fetcher: forecast({ "2026-12-04": 40, "2026-12-05": 70, "2026-12-06": 75 }), now: fri });
    expect(r).toMatchObject({ alerts: 1, told: 0 });
    expect(h.sms).toHaveLength(0);
    expect(await rainAlertsAhead(fri)).toEqual([{ orderId: ids[1], date: "2026-12-06", chance: 75, told: null }]);
    // once per order and day
    expect((await runRainAlerts({ fetcher: forecast({ "2026-12-06": 75 }), now: fri })).alerts).toBe(0);
  });

  it("customer told only with consent and the Owner's words", async () => {
    h.s = { rainAlert: true, rainAlertCustomer: true, rainAlertWords: "Hup Up Attractions: rain on {date} ({chance}%). Call {phone}." };
    h.consent = false;
    const sun = new Date("2026-12-06T17:00:00Z");
    expect(await runRainAlerts({ fetcher: forecast({ "2026-12-07": 90 }), now: sun })).toMatchObject({ alerts: 1, told: 0 });
    expect(h.sms).toHaveLength(0);
    h.consent = true;
    const mon = new Date("2026-12-07T17:00:00Z");
    expect(await runRainAlerts({ fetcher: forecast({ "2026-12-08": 90 }), now: mon })).toMatchObject({ alerts: 1, told: 1 });
    expect(h.sms).toEqual(["Hup Up Attractions: rain on Tuesday, December eighth (90%). Call (845) 777-7585."]);
    expect((await rainAlertsAhead(mon)).find((a) => a.orderId === ids[3])?.told).toBe("text");
  });
});
