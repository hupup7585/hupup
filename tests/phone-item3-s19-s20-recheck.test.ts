import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone item 3 (Hark for Abraham, Dec 1, 2026): S19 and S20 re-checked with whole simulated calls against the newer
 * rules: decision 38 (a Chanukah Friday is never kept for Mutze Shabbes; box 150 is not offered in Chanukah), the
 * Chanukah Mutze Shabbes Saturday (offered, at the Chanukah price setting) and its delivery time (Rabbeinu Tam + the
 * Admin minutes, 150 to start, rounded to 5 minutes). Every welcome-back call is made on Saturday night after Shabbes.
 *  - S19: a Friday plus Mutze Shabbes item from welcome back keeps its Sunday pickup, and a later item for that Friday
 *    goes on the same booking (Chol Hamoed); a Chanukah Friday keeps its own pickup and also stays one booking.
 *  - S20: "Friday only" for that Friday later on the call is not overridden by the earlier Mutze Shabbes span. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { mutzeDeliveryAt } from "@/lib/staff-mutze";
import { friMutzePickup } from "@/lib/holiday-rentals";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
const tick = () => at(new Date(Date.now() + 8000));
const said = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" | ");
const ordersOf = async (sid: string) => (await db.select().from(schema.orders).where(eq(schema.orders.callSid, sid)).orderBy(desc(schema.orders.id)));
const itemsOf = async (orderId: number) => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId))).map((i) => i.productId).sort();

let soft = 0;
let blue = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  delete process.env.VERCEL_ENV;
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2026-11-26T16:00:00Z"));
  const { byName } = await seedPhoneCatalog();
  soft = byName["Soft Hop"].id;
  blue = byName["Blue Bounce"].id;
});

/** Call 1 books the Soft Hop (balloon key 1) for this date and hangs up with it in the cart. */
const bookSoftHop = (sid: string, from: string, mmdd: string, box150?: "1" | "2") => simulateCall({ sid, from, keys: ["1", "1", "1", null, "1", mmdd, ...(box150 ? [box150] : ["1"]), null], before: tick });
/** Call 2: welcome back (1), then keep shopping for the same day (1), the Blue Bounce (balloon key 3), then the cart. */
const resumeAndAddBlue = (sid: string, from: string) => simulateCall({ sid, from, keys: ["1", "1", "1", "1", "3", "1", "1", null, "0"], before: tick });

describe("S19 re-checked: a Chanukah Friday from welcome back (decision 38: never kept for Mutze Shabbes)", () => {
  for (const [friday, mmdd, call1, call2] of [
    ["2026-12-04", "1204", "2026-11-26T16:00:00Z", "2026-11-29T02:30:00Z"], // Chanukah Friday Dec 4; welcome back Saturday night Nov 28
    ["2026-12-11", "1211", "2026-11-30T16:00:00Z", "2026-12-06T02:30:00Z"], // Chanukah Friday Dec 11; welcome back Saturday night Dec 5
  ] as const) {
    it(`${friday}: no Mutze Shabbes choice on call 1; after Shabbes the old item and a new one for that Friday are one booking with one pickup`, async () => {
      const from = `+1845555${friday.slice(8)}11`;
      at(new Date(call1));
      const one = await bookSoftHop(`CAs19c1-${friday}`, from, mmdd);
      expect(one.problems, transcript(one)).toEqual([]);
      expect(said(one)).not.toMatch(/keep your rental for Mutze Shabbes/); // box 150 is not offered in Chanukah
      const [first] = await ordersOf(`CAs19c1-${friday}`);
      expect(first.eventDate).toBe(friday);
      at(new Date(call2));
      const sid = `CAs19c2-${friday}`;
      const two = await resumeAndAddBlue(sid, from);
      expect(two.problems, transcript(two)).toEqual([]);
      expect(said(two)).toMatch(/Welcome back!/);
      const rows = await ordersOf(sid);
      expect(rows, transcript(two)).toHaveLength(1);
      expect([rows[0].eventDate, rows[0].pickupDate]).toEqual([friday, first.pickupDate]);
      expect(rows[0].pickupDate).not.toBe(friMutzePickup(friday)); // never the Sunday Mutze pickup
      expect(await itemsOf(rows[0].id)).toEqual([soft, blue].sort());
      expect(rows[0].subtotalCents).toBe(16500 + 18500);
    });
  }
});

describe("S19 and S20 re-checked: a Chol Hamoed Friday kept for Mutze Shabbes (not Chanukah)", () => {
  const FRIDAY = "2028-04-14";
  it("S19: box 149 on call 1; after Shabbes, welcome back keeps the Sunday pickup and a new item for that Friday joins the same booking", async () => {
    const from = "+18455551401";
    at(new Date("2028-03-27T16:00:00Z"));
    const one = await bookSoftHop("CAs19h1", from, "0414", "2");
    expect(one.problems, transcript(one)).toEqual([]);
    expect(said(one)).toContain("For Friday and Mutze Shabbes, you will be charged for only one and a half days, a total of 247 dollars and 50 cents. Your rental will be picked up on Sunday, April sixteenth, at 9:00 AM.");
    at(new Date("2028-04-09T02:30:00Z")); // Saturday night Apr 8, after Shabbes
    const two = await resumeAndAddBlue("CAs19h2", from);
    expect(two.problems, transcript(two)).toEqual([]);
    const rows = await ordersOf("CAs19h2");
    expect(rows, transcript(two)).toHaveLength(1);
    expect([rows[0].eventDate, rows[0].pickupDate]).toEqual([FRIDAY, "2028-04-16"]);
    expect(await itemsOf(rows[0].id)).toEqual([soft, blue].sort());
    expect(rows[0].subtotalCents).toBe(Math.round((16500 + 18500) * 1.5)); // both one and a half days
    expect(said(two)).toContain("Your rental total is 525 dollars");
  });

  it("S20: after welcome back, 'Friday only' for that Friday books the new item Friday only (picked up Saturday night, one day); the kept item stays Friday plus Mutze Shabbes", async () => {
    const from = "+18455551402";
    at(new Date("2028-03-27T16:00:00Z"));
    const one = await bookSoftHop("CAs20h1", from, "0414", "2");
    expect(one.problems, transcript(one)).toEqual([]);
    at(new Date("2028-04-09T02:30:00Z"));
    // welcome back (1), another day (2), the same Friday, 1 = correct (Friday only), balloons (1), Blue Bounce (3), add (1)
    const two = await simulateCall({ sid: "CAs20h2", from, keys: ["1", "1", "2", "0414", "1", "1", "3", "1", null, "0"], before: tick });
    expect(two.problems, transcript(two)).toEqual([]);
    const rows = await ordersOf("CAs20h2");
    const fridayOnly = rows.find((o) => o.pickupDate === "2028-04-15");
    const kept = rows.find((o) => o.pickupDate === "2028-04-16");
    expect(fridayOnly, transcript(two)).toBeDefined();
    expect(await itemsOf(fridayOnly!.id)).toEqual([blue]);
    expect(fridayOnly!.subtotalCents).toBe(18500);
    expect(await itemsOf(kept!.id)).toEqual([soft]);
    expect(kept!.subtotalCents).toBe(24750);
  });
});

describe("Mutze Shabbes Saturday from welcome back (Chanukah): the Chanukah price and the delivery time", () => {
  it("call 1 hears the delivery clock time; after Shabbes, welcome back checks out at the Chanukah Mutze price with that same time saved", async () => {
    await saveSetting("mutzePriceChanukah" as never, "percent:200" as never); // the Owner's Chanukah Mutze Shabbes price
    const from = "+18455551212";
    at(new Date("2026-11-30T16:00:00Z"));
    const one = await bookSoftHop("CAmz1", from, "1212");
    expect(one.problems, transcript(one)).toEqual([]);
    const time = mutzeDeliveryAt("2026-12-12", (await getSettings()) as never).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
    expect(said(one)).toContain(`We will deliver your rental on Mutze Shabbes, about two and a half hours after the zman, at ${time}.`);
    at(new Date("2026-12-06T02:30:00Z")); // Saturday night Dec 5, after Shabbes
    const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#", "1", "1"];
    const two = await simulateCall({ sid: "CAmz2", from, keys: ["1", "1", null, ...CHECKOUT], before: tick });
    expect(two.problems, transcript(two)).toEqual([]);
    const [o] = await ordersOf("CAmz2");
    expect([o.eventDate, o.pickupDate, o.status], transcript(two)).toEqual(["2026-12-12", "2026-12-13", "PENDING_PAYMENT"]);
    expect(o.deliveryTime).toBe(`Mutze Shabbos, delivery from ${time}`);
    expect(said(two)).toContain("330 dollars for the jumping balloon"); // 200 percent of the 165-dollar one-day price
    await saveSetting("mutzePriceChanukah" as never, "percent:100" as never);
  });
});
