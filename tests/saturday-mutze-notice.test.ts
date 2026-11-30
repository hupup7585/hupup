import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hark for Abraham, Nov 30, 2026, 12:58 AM ET (final flow; one recording, words final 1:04 AM ET): a caller who picks a Saturday
 * when Mutze Shabbes is offered for it (Chanukah and Chol Hamoed weeks; regular weeks only with the Admin switch On)
 * hears slot saturday_mutze_notice with the delivery time (Rabbeinu Tam + 150 minutes, rounded to 5), then
 * delivery_someone_home, no key, and the booking goes on with that Saturday night as the date, picked up Sunday.
 * Otherwise today's closed message. Whole simulated calls (key 1, item, date). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { GeoLocation, Zmanim } from "@hebcal/core";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { phoneMutzeSaturday } from "@/lib/mutze-price";
import { saveSetting } from "@/lib/settings";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T16:00:00Z")); // Monday noon, New York
  process.env.HUP_CALENDAR_NOW = "2026-11-30T16:00:00Z";
  await seedPhoneCatalog();
});

const heard = (r: CallResult) => r.steps.flatMap((s) => s.said);
let n = 0;
const sid = () => `CAsm${String(++n).padStart(4, "0")}`;
const CLOSED = PROMPTS.date_closed.text.split("{")[0].trim();
const NOTICE = PROMPTS.saturday_mutze_notice.text.split("{time}")[0].trim();
/** Hebcal (independent of our own sun math): sunset in Monroe NY + 72 minutes (Rabbeinu Tam) + 150, rounded to 5. */
function hebcalDelivery(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const z = new Zmanim(new GeoLocation(null, 41.3407, -74.1679, 0, "America/New_York"), new Date(y, m - 1, d), false);
  const at = z.sunset().getTime() + (72 + 150) * 60_000;
  const five = 5 * 60_000;
  return new Date(Math.round(at / five) * five).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}
async function callFor(mmdd: string) {
  const c = sid();
  const r = await simulateCall({ sid: c, from: `+1845559${c.slice(-4)}`, keys: ["1", "1", "1", null, "1", mmdd], endCall: false, maxSteps: 40 });
  const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, c));
  return { c, r, s };
}
async function heldOrders(callSid: string) {
  const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid));
  const ids = ((s?.data as { dayOrderIds?: number[] } | null)?.dayOrderIds ?? []).concat(s?.orderId ? [s.orderId] : []);
  return ids.length ? db.select().from(schema.orders).where(inArray(schema.orders.id, [...new Set(ids)])) : [];
}

describe("Saturday picked, Mutze Shabbes offered: the notice, then a Saturday-night booking picked up Sunday", () => {
  it("the exact final words, one recording (Abraham, 1:04 AM ET)", () => {
    expect(PROMPTS.saturday_mutze_notice.text).toBe("We are closed on Shabbes. We will deliver your rental on Mutze Shabbes, about two and a half hours after the zman, at {time}.");
    expect("saturday_closed_shabbes" in PROMPTS).toBe(false);
  });

  for (const [mmdd, iso] of [["1205", "2026-12-05"], ["1212", "2026-12-12"]] as const)
    it(`Chanukah Saturday ${iso}: notice with the Hebcal time, no key; booked Saturday night, pickup Sunday`, async () => {
      const { c, r } = await callFor(mmdd);
      expect(r.problems, transcript(r)).toEqual([]);
      const lines = heard(r);
      const i = lines.findIndex((l) => l.startsWith(NOTICE));
      expect(i, transcript(r)).toBeGreaterThan(-1);
      expect(lines[i]).toBe(PROMPTS.saturday_mutze_notice.text.replace("{time}", hebcalDelivery(iso)));
      expect(lines[i + 1]).not.toBe(DELIVERY_SOMEONE_HOME); // Abraham, Nov 30, 2026, 12:56 PM: only at the end of the paid call
      expect(lines.some((l) => l.startsWith(CLOSED)), transcript(r)).toBe(false); // not the plain closed message
      // the usual next step: the item is added for that Saturday night
      const orders = await heldOrders(c);
      expect(orders.map((o) => [o.eventDate, o.pickupDate]), transcript(r)).toEqual([[iso, iso === "2026-12-05" ? "2026-12-06" : "2026-12-13"]]);
      // Abraham, Nov 30, 2026, 12:56 PM: never before payment (this call stops before checkout)
      expect(lines.filter((l) => l === DELIVERY_SOMEONE_HOME)).toHaveLength(0);
    });

  it("priced with the Mutze Shabbes price setting for Chanukah (75 percent)", async () => {
    await saveSetting("mutzePriceChanukah" as never, "percent:75" as never);
    const { c } = await callFor("1205");
    const [o] = await heldOrders(c);
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    const rental = items.reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
    expect(o.offerDiscountCents).toBe(rental - Math.round(rental * 0.75)); // money off
    await saveSetting("mutzePriceChanukah" as never, "percent:100" as never);
  });

  it("a regular-week Saturday with the switch Off keeps the closed message", async () => {
    expect(phoneMutzeSaturday("2026-12-19", {}, () => false)).toBe(false);
    const { c, r } = await callFor("1219");
    expect(heard(r).some((l) => l.startsWith(NOTICE))).toBe(false);
    expect(heard(r).some((l) => l.startsWith(CLOSED) || l.startsWith(PROMPTS.closed_day_intro.text.split("{")[0].trim())), transcript(r)).toBe(true); // today's closed message (box 17 here)
    expect(await heldOrders(c)).toEqual([]);
  });

  it("the regular-weeks switch (Off, Abraham changes it on the Offers page): On gives a regular Saturday the same notice", async () => {
    expect(phoneMutzeSaturday("2026-12-19", { phoneMutzeRegularWeeks: true }, () => false)).toBe(true);
    await saveSetting("phoneMutzeRegularWeeks" as never, true as never);
    const { c, r } = await callFor("1219");
    expect(heard(r).some((l) => l.startsWith(NOTICE)), transcript(r)).toBe(true);
    expect((await heldOrders(c)).map((o) => [o.eventDate, o.pickupDate])).toEqual([["2026-12-19", "2026-12-20"]]);
    await saveSetting("phoneMutzeRegularWeeks" as never, false as never);
  });
});
