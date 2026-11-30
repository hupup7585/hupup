import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET (deep-check column, phone only, whole calls). Box 18's second day ("To add it also for
 * Monday, for only {price} more, press 2") is priced as its own two-day price, never with an offer (Abraham, Nov 20).
 * B36: a caller whose Sunday is their free 4th Sunday heard "82 dollars and 50 cents more"; key 2 charged $267 more.
 * B37: a caller with a 10% customer discount heard "82 dollars and 50 cents more"; key 2 charged $99 more and the
 *      discount line was gone.
 *      Now key 2 is not offered to such a caller (box 18 plays as when the next day cannot be added), so the price
 *      said is always the price charged; key 1 keeps the offer.
 * B40: on the last date the phone books, key 2 booked the day after it (past the limit). Now not offered. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { saveSetting } from "@/lib/settings";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
const tick = () => at(new Date(Date.now() + 8000));
/** A Soft Hop for the date, stopping at box 18 (the script ends there: the caller hangs up). */
const toBox18 = (mmdd: string) => ["1", "1", "1", null, "1", mmdd];
const box18 = async (sid: string, from: string, mmdd: string) => {
  const r = await simulateCall({ sid, from, keys: toBox18(mmdd), before: tick });
  expect(r.problems, transcript(r)).toEqual([]);
  const step = r.steps.find((x) => x.action.startsWith("date-ask"));
  expect(step, transcript(r)).toBeTruthy();
  return step!.said.join(" ");
};

describe("box 18 key 2: the price said is the price charged", () => {
  it("B36: the caller's free 4th Sunday: key 2 not offered; another caller on that Sunday still hears it", async () => {
    await saveSetting("offerFourthSundayOn" as never, true as never);
    const from = "+18455536001";
    const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: from }).returning();
    const [soft] = (await db.select().from(schema.products)).filter((p) => p.name === "Soft Hop");
    for (const d of ["2026-12-27", "2027-01-03", "2027-01-10"]) {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: d, pickupDate: d, subtotalCents: soft.priceCents, totalCents: soft.priceCents, paidCents: soft.priceCents } as never).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: soft.id, qty: 1, unitPriceCents: soft.priceCents });
    }
    expect(await box18("CAb36a", from, "0117")).not.toMatch(/To add it also for/);
    expect(await box18("CAb36b", "+18455536002", "0117")).toMatch(/To add it also for Monday, for only 82 dollars and 50 cents more/);
    await saveSetting("offerFourthSundayOn" as never, false as never);
  });

  it("B37: a caller with a customer discount: key 2 not offered; and key 2 then means a different date (as when no second day)", async () => {
    const from = "+18455537001";
    await db.insert(schema.customerDiscounts).values({ phone: from, kind: "percent", percent: "10" });
    const said = await box18("CAb37a", from, "0119");
    expect(said).not.toMatch(/To add it also for/);
    const r = await simulateCall({ sid: "CAb37b", from, keys: [...toBox18("0119"), "2"], before: tick });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(r.steps.some((x) => x.action.startsWith("date?") || x.action === "date"), transcript(r)).toBe(true);
    expect(await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb37b"))).toHaveLength(0);
  });

  it("B40: the last date the phone books: key 2 (the day after) not offered", async () => {
    expect(await box18("CAb40a", "+18455540001", "0412")).not.toMatch(/To add it also for/);
    expect(await box18("CAb40b", "+18455540002", "0411")).toMatch(/To add it also for/); // the day before the limit: still offered
  });
});
