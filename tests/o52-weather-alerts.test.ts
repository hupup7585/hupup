import { describe, expect, it, vi } from "vitest";

/* O52 (Phase 1): serious weather alerts on booked days, one email per alert to the Owner. Off = today. */
const h = vi.hoisted(() => ({ emails: [] as string[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.fail ? { sent: false } : (h.emails.push(subject), { sent: true })), sendSms: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { alertDays, runWeatherAlerts } from "@/lib/weather-alerts";

const now = new Date("2026-12-03T15:00:00Z");
const feed = (sev: string) => (async () =>
  new Response(JSON.stringify({ features: [{ properties: { id: "urn:nws:1", event: "Winter Storm Warning", severity: sev, headline: "Winter Storm Warning until Friday", onset: "2026-12-04T05:00:00Z", ends: "2026-12-05T20:00:00Z" } }] }), { status: 200 })) as unknown as typeof fetch;

describe("O52 weather alerts", () => {
  it("off by default: nothing is read", async () => {
    expect(SETTING_DEFAULTS.weatherAlertsOn).toBe(false);
    expect(await runWeatherAlerts({ fetcher: feed("Severe"), now })).toBeNull();
  });
  it("the days an alert covers, within the next 3", () => {
    expect(alertDays({ id: "a", event: "", severity: "Severe", headline: "", onset: "2026-12-04T05:00:00Z", ends: "2026-12-05T20:00:00Z" }, now)).toEqual(["2026-12-04", "2026-12-05"]);
  });
  it("on: a severe alert on a booked day emails once; minor alerts and unbooked days do not", async () => {
    await saveSetting("weatherAlertsOn" as never, true as never);
    clearSettingsCache();
    expect(await runWeatherAlerts({ fetcher: feed("Severe"), now })).toEqual({ checked: 1, emailed: 0 });
    const [c] = await db.insert(schema.customers).values({ name: "Weather Test", phone: "+18455550993" }).returning();
    await db.insert(schema.orders).values({ customerId: c.id, eventDate: "2026-12-04", pickupDate: "2026-12-05", status: "CONFIRMED", channel: "POS", deliveryAddress: "1 Test Rd, Monroe NY", subtotalCents: 0 } as never);
    expect(await runWeatherAlerts({ fetcher: feed("Minor"), now })).toEqual({ checked: 0, emailed: 0 });
    expect(await runWeatherAlerts({ fetcher: feed("Severe"), now })).toEqual({ checked: 1, emailed: 1 });
    expect(h.emails[0]).toContain("Winter Storm Warning");
    expect(await runWeatherAlerts({ fetcher: feed("Severe"), now })).toEqual({ checked: 1, emailed: 0 });
  });
  it("audit Dec 3, 2026: an alert whose email failed is tried again on the next run, then only once", async () => {
    const other = (async () => new Response(JSON.stringify({ features: [{ properties: { id: "urn:nws:2", event: "Ice Storm Warning", severity: "Extreme", headline: "Ice Storm Warning", onset: "2026-12-04T05:00:00Z", ends: "2026-12-04T20:00:00Z" } }] }), { status: 200 })) as unknown as typeof fetch;
    h.fail = true;
    expect(await runWeatherAlerts({ fetcher: other, now })).toEqual({ checked: 1, emailed: 0 });
    h.fail = false;
    expect(await runWeatherAlerts({ fetcher: other, now })).toEqual({ checked: 1, emailed: 1 });
    expect(await runWeatherAlerts({ fetcher: other, now })).toEqual({ checked: 1, emailed: 0 });
  });
  it("audit Dec 3, 2026: how many days ahead is a setting (3 by default)", () => {
    expect(SETTING_DEFAULTS.weatherAlertDays).toBe("3");
    const far = { id: "a", event: "", severity: "Severe", headline: "", onset: "2026-12-08T05:00:00Z", ends: "2026-12-08T20:00:00Z" };
    expect(alertDays(far, now)).toEqual([]);
    expect(alertDays(far, now, 5)).toEqual(["2026-12-08"]);
  });
});
