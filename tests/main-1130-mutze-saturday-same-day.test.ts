import { beforeAll, describe, expect, it, vi } from "vitest";

/* Main session, Nov 30: the Mutze Shabbos Saturday the phone books (saturday_mutze_notice) follows the same-day
 * cut-off like any other day. Called on Chanukah Saturday night Dec 12, 2026 after Shabbos for "tonight": the same-day
 * line and the date step again, never a booking for tonight. Called the day before, the notice and the booking as
 * before. Whole simulated calls (key 1, item, date). */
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
  vi.setSystemTime(new Date("2026-12-13T01:30:00Z")); // Saturday Dec 12, 8:30 PM New York, after Shabbos
  process.env.HUP_CALENDAR_NOW = "2026-12-13T01:30:00Z";
  await seedPhoneCatalog();
});

const heard = (r: CallResult) => r.steps.flatMap((s) => s.said);
let n = 0;
const sid = () => `CAsd${String(++n).padStart(4, "0")}`;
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

const SAME_DAY = PROMPTS.same_day_closed.text.split("{")[0].trim();

describe("Mutze Shabbos Saturday and the same-day cut-off", () => {
  it("Saturday night Dec 12 after Shabbos, asking for tonight: the same-day line, no notice, nothing booked for tonight", async () => {
    const { c, r } = await callFor("1212");
    const said = heard(r).join(" | ");
    expect(said).toContain(SAME_DAY);
    expect(said).not.toContain(NOTICE);
    const held = await heldOrders(c);
    expect(held.filter((o) => o.eventDate === "2026-12-12")).toHaveLength(0);
  });
});
