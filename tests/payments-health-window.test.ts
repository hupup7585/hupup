import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Payments deep audit (Dec 4, 2026): the Sola health check's hours (8 AM to 10 PM Eastern) and how often it runs (every
 * 15 minutes) were fixed in code. They are now three settings in All Settings > Payments with today's values as defaults.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/payments-closed", async (orig) => ({ ...(await orig<typeof import("@/lib/payments-closed")>()), paymentsClosed: async () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { STATE_KEY, healthWindow, runSolaHealthCheck } from "@/lib/payments-daily";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const settings = async () => (await getSettings()) as unknown as Record<string, unknown>;
const ok = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [] }))) as unknown as typeof fetch;

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "test";
  process.env.SOLA_PHONEPAY_PIN = "1234";
});
beforeEach(async () => {
  await db.update(schema.appSettings).set({ value: {} as never }).where(eq(schema.appSettings.key, STATE_KEY));
});

describe("Sola health check hours and minutes are editable", () => {
  it("defaults are today's: 8 AM to 10 PM, every 15 minutes; bad values fall back", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.solaHealthFromHour, d.solaHealthToHour, d.solaHealthEveryMinutes]).toEqual(["8", "22", "15"]);
    expect(healthWindow(d)).toEqual({ from: 8, to: 22, everyMs: 15 * 60_000 });
    expect(healthWindow({})).toEqual({ from: 8, to: 22, everyMs: 15 * 60_000 });
    expect(healthWindow({ solaHealthFromHour: "20", solaHealthToHour: "9" })).toMatchObject({ from: 8, to: 22 });
    expect(healthWindow({ solaHealthFromHour: "x", solaHealthToHour: "99", solaHealthEveryMinutes: "1" })).toEqual({ from: 8, to: 22, everyMs: 15 * 60_000 });
    expect(healthWindow({ solaHealthFromHour: "6", solaHealthToHour: "24", solaHealthEveryMinutes: "30" })).toEqual({ from: 6, to: 24, everyMs: 30 * 60_000 });
    for (const k of ["solaHealthFromHour", "solaHealthToHour", "solaHealthEveryMinutes"]) expect(configDef(k)?.group, k).toBe("Payments");
  });

  it("the check follows the Admin hours and minutes", async () => {
    await set("solaHealthCheck", true);
    const sevenAm = new Date("2027-03-10T12:00:00Z"); // 7 AM Eastern: before 8, no check
    expect(await runSolaHealthCheck(await settings(), { now: sevenAm, fetcher: ok })).toBeNull();
    await set("solaHealthFromHour", "6");
    await set("solaHealthEveryMinutes", "30");
    expect(await runSolaHealthCheck(await settings(), { now: sevenAm, fetcher: ok })).not.toBeNull();
    // 20 minutes later: inside the 30 minutes, not checked again
    expect(await runSolaHealthCheck(await settings(), { now: new Date(sevenAm.getTime() + 20 * 60_000), fetcher: ok })).toBeNull();
    expect(await runSolaHealthCheck(await settings(), { now: new Date(sevenAm.getTime() + 30 * 60_000), fetcher: ok })).not.toBeNull();
    await set("solaHealthFromHour", "8");
    await set("solaHealthEveryMinutes", "15");
    await set("solaHealthCheck", false);
  });
});
