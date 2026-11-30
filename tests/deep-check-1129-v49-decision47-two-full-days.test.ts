import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V49 (decision 47, Abraham, 10:21 PM, final): "Everything should be calculated as a
   second full day (2 full day prices)." On a booking priced as two full days every item and add-on is charged two full
   days (ocean balls, laser sets), never 50% and never the rentals only:
   - (the Chanukah Friday to Sunday case is tested with the main session's offers.ts change, 5708d96);
   - Friday plus Mutze Shabbes when the Owner sets it to 2 days (Admin), the one two-full-day booking the phone makes:
     whole simulated call, the ocean balls price heard = what the cart adds = two full days.
   Both failed before: the Friday plus Mutze branch charged the rentals only (ocean balls one day, $10 heard). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq, inArray } from "drizzle-orm";
import { bestOfferFor } from "@/lib/offers";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-04-04T16:00:00Z")); // Tuesday noon, New York (Pesach 2028 within reach)
  process.env.HUP_CALENDAR_NOW = "2028-04-04T16:00:00Z";
  await seedPhoneCatalog();
  // the Admin prices of the three ocean ball sets
  for (const [name, cents] of [["200 ocean balls", 1000], ["500 ocean balls", 1500], ["700 ocean balls", 2000]] as const)
    await db.update(schema.products).set({ priceCents: cents }).where(eq(schema.products.name, name));
});

/** "15 dollars" / "22 dollars and 50 cents" -> cents */
const cents = (t: string) => {
  const m = /(\d+) dollars?(?: and (\d+) cents?)?/.exec(t);
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : NaN;
};
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");
let n = 0;
const sid = () => `CA29${String(++n).padStart(4, "0")}`;
const subtotal = async (callSid: string) => {
  const s = (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)))[0];
  const ids = ((s?.data as { dayOrderIds?: number[] } | null)?.dayOrderIds ?? []).concat(s?.orderId ? [s.orderId] : []);
  const os = ids.length ? await db.select().from(schema.orders).where(inArray(schema.orders.id, [...new Set(ids)])) : [];
  return os.reduce((t, o) => t + (o.subtotalCents ?? 0), 0);
};
/** Go on with the same call from the last screen's key step, with these keys. */
async function more(callSid: string, from: string, r: CallResult, keys: (string | null)[]) {
  const last = [...r.steps].reverse().find((s) => /<Gather[^>]*action="([^"]+)"/.test(s.xml))!;
  const action = /<Gather[^>]*action="([^"]+)"/.exec(last.xml)![1].replace(/&amp;/g, "&").replace(/^.*\/api\/voice\//, "");
  const [a, q] = action.split("?");
  return simulateCall({ sid: callSid, from, keys, start: { action: a, query: q ?? "" }, endCall: false, maxSteps: 40 });
}
/** The price spoken in the offer line (the line's words around {price}), as cents. */
function spoken(r: CallResult, key: keyof typeof PROMPTS) {
  const [before, after] = PROMPTS[key].text.split("{price}");
  const all = heard(r);
  const i = all.lastIndexOf(before.trim());
  expect(i, `"${before}" not heard:\n${transcript(r)}`).toBeGreaterThan(-1);
  const rest = all.slice(i + before.trim().length);
  return cents(rest.slice(0, rest.indexOf(after.trim().slice(0, 8))));
}

const lines = [
  { id: 1, productId: 1, qty: 1, unitPriceCents: 16500, category: "Jumping Balloons", name: "Soft Hop" },
  { id: 2, productId: 2, qty: 1, unitPriceCents: 1000, category: "Ocean Balls", name: "200 ocean balls" },
  { id: 3, productId: 3, qty: 1, unitPriceCents: 11000, category: "Laser Tag", name: "6 Laser Guns" },
];
const all = lines.reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
const none = async () => null;

describe("V49 decision 47: two full days for every item and add-on", () => {
  it("Friday plus Mutze Shabbes set to 2 days (Chol Hamoed, Apr 14, 2028): every line in full", async () => {
    const r = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2028-04-14", pickupDate: "2028-04-16", spanDays: 0 }, lines, { holidayFridayMutzeDays: "2" } as never, none);
    expect(r.discountCents).toBe(-all);
  });
  it("whole call, Friday plus Mutze Shabbes at 2 days: 200 ocean balls heard at two full days and charged exactly that", async () => {
    await saveSetting("holidayFridayMutzeDays" as never, "2" as never);
    const c = sid();
    const from = `+1845557${c.slice(-4)}`;
    const r = await simulateCall({ sid: c, from, keys: ["1", "1", "1", null, "1", "0414", "2", "9"], endCall: false, maxSteps: 60 });
    expect(r.problems, transcript(r)).toEqual([]);
    // item 21 (Abraham, Nov 29, 10:19 / 10:24 PM): two full days is not below the full price, so the line without "only"
    const price = spoken(r, "ocean_200_full");
    expect(price, transcript(r)).toBe(2 * 1000);
    const before = await subtotal(c);
    const r2 = await more(c, from, r, ["1"]);
    expect(r2.problems, transcript(r2)).toEqual([]);
    expect((await subtotal(c)) - before).toBe(price);
    await saveSetting("holidayFridayMutzeDays" as never, "1.5" as never);
  });
});
