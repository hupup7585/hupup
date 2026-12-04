import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check 06:00 M69 (Nov 28, 2026): the Nov 27 phone fixes 13 and 25 (28ce5cb) were covered by source-text checks
 * only. These are simulated calls through handleVoice on an in-memory database.
 *   13: a caller waiting for staff with hold music is never cut off by the Shabbes cut-off check (any other step is)
 *   25: two staff legs ending at the same moment both come off the list, so the call moves on (no stalled rounds)
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { bookingCutoff } from "@/lib/jewish-calendar";
import { getSettings } from "@/lib/settings";
import { setTwilioForTests } from "@/lib/twilio-client";
import { ringAttempts, ringListFor } from "@/lib/ivr/routing";

const FROM = "+18455550177";
const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: FROM });

let productId = 0;
beforeAll(async () => {
  await (await import("@/lib/settings")).saveSetting("staffWaitP29" as never, false as never); // the staff waits before P29 (Dec 3, 2026); P29 has its own test
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true, ivrDigit: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Bouncer", priceCents: 15000, quantity: 1, active: true, sortOrder: 1 }).returning();
  productId = p.id;
});
afterEach(() => {
  delete process.env.HUP_CALENDAR_NOW;
  setTwilioForTests(undefined);
});
afterAll(() => setTwilioForTests(undefined));

/** A caller session with one held rental day (item in the cart, nothing paid). */
async function heldCart(sid: string) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "HOLD", channel: "PHONE", eventDate: "2026-12-13", pickupDate: "2026-12-14", subtotalCents: 15000, holdExpiresAt: new Date(Date.now() + 3600_000), callSid: sid } as typeof schema.orders.$inferInsert)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: 15000 } as typeof schema.orderItems.$inferInsert);
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: FROM, orderId: o.id, data: { dayOrderIds: [o.id] } as never });
  return o.id;
}

/** A moment inside the phone's Shabbes cut-off (between the cut-off and candle lighting) on Friday Dec 4, 2026. */
async function insideCutoff() {
  const st = await getSettings();
  for (let m = 15 * 60; m < 18 * 60; m += 1) {
    const at = new Date(Date.UTC(2026, 11, 4, 5 + Math.floor(m / 60), m % 60)); // 5 h = EST offset
    // the phone's own cut-off (since the closing line, Dec 1, 2026: 16 minutes before shkiah, src/lib/closing-line.ts)
    if (bookingCutoff(at, st as never, (await import("@/lib/closing-line")).cutoffMinutesBeforeCandles(st as never)).cut) return at;
  }
  throw new Error("no cut-off moment found on Friday Dec 4, 2026");
}

describe("deep check 0600 M69, item 13: hold music for staff is cut-off free", () => {
  it("control: inside the cut-off, an ordinary booking step saves the cart and ends the call", async () => {
    process.env.HUP_CALENDAR_NOW = (await insideCutoff()).toISOString();
    await heldCart("CAm69cut1");
    const twiml = await call("CAm69cut1", "cart");
    expect(twiml).toContain("<Hangup");
  });

  it("the staff hold-music wait (staff-hold) and its queue exit keep the caller waiting, no Record inside the wait", async () => {
    process.env.HUP_CALENDAR_NOW = (await insideCutoff()).toISOString();
    const id = await heldCart("CAm69cut2");
    const wait = await call("CAm69cut2", "staff-hold", { QueueTime: "5" }, { k: "0" });
    expect(wait).not.toContain("<Hangup");
    expect(wait).not.toContain("<Record");
    expect(wait).toMatch(/<(Play|Pause)/);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("HOLD"); // the cart is not touched by a wait step
    const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, "CAm69cut2"));
    expect(s.data?.shabbesSaved).toBeUndefined();
  });
});

describe("deep check 0600 M69, item 25: staff legs ending at once", () => {
  it("both legs come off the list and the caller moves on exactly once", async () => {
    const redirects: string[] = [];
    setTwilioForTests({
      calls: Object.assign((sid: string) => ({ update: async (p: { url: string }) => (redirects.push(`${sid} ${p.url}`), {}) }), { create: async () => ({ sid: "CAnewleg" }) }),
    });
    await db.insert(schema.callSessions).values({ callSid: "CAm69caller", fromNumber: FROM, data: { staffLegs: ["CAlegA", "CAlegB"] } as never });
    await Promise.all([
      call("CAlegA", "staff-leg-status", { CallStatus: "no-answer" }, { c: "CAm69caller", k: "0", i: "99" }),
      call("CAlegB", "staff-leg-status", { CallStatus: "no-answer" }, { c: "CAm69caller", k: "0", i: "99" }),
    ]);
    const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, "CAm69caller"));
    expect(s.data?.staffLegs ?? []).toEqual([]);
    // the last round is over (i past every step): the caller goes to voicemail, once
    expect(redirects.filter((r) => r.startsWith("CAm69caller ") && r.includes("voicemail"))).toHaveLength(1);
    expect(s.data?.missed).toBe("no_answer");
  });
});

describe("deep check 0600 M69, item 26: the hold safety limit counts the staff announcement and press-1 waits", () => {
  it("a wait just past ring time alone keeps the music; past rings plus accept waits, the caller leaves the queue", async () => {
    const st = await getSettings();
    const list = ringListFor(st as never, "0");
    const rounds = (list.mode === "simultaneous" ? 1 : Math.max(1, list.targets.length)) * ringAttempts(st as never, "0");
    const ringOnly = Math.max(20, ...list.targets.map((t) => t.ringSeconds)) * rounds + 60; // the limit before the fix
    await db.insert(schema.callSessions).values({ callSid: "CAm69q", fromNumber: FROM, data: {} as never });
    const early = await call("CAm69q", "staff-hold", { QueueTime: String(ringOnly + 1) }, { k: "0" });
    expect(early).not.toContain("<Leave");
    const late = await call("CAm69q", "staff-hold", { QueueTime: String(ringOnly + 24 * rounds + 1) }, { k: "0" });
    expect(late).toContain("<Leave");
  });
});

describe("deep check 0600 M69, item 27: no keypad card retry after the Shabbes cut-off", () => {
  it("press 1 to try again: a new card entry before the cut-off, the payment leg ends inside it", async () => {
    const { handlePayVoice, _payLegToken } = await import("@/lib/stripe-pay-voice");
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-13", pickupDate: "2026-12-14", subtotalCents: 15000, totalCents: 16000, holdExpiresAt: new Date(Date.now() + 3600_000) } as typeof schema.orders.$inferInsert)
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: 15000 } as typeof schema.orderItems.$inferInsert);
    const sid = "CApayleg27";
    process.env.STRIPE_PHONE_PAY_MODE = "owner_test"; // the keypad card path is off today; on for this test only
    const retry = () => handlePayVoice("retry", new URLSearchParams({ o: String(o.id), n: "1", t: _payLegToken(o.id, sid) }), { CallSid: sid, Digits: "1" });
    process.env.HUP_CALENDAR_NOW = "2026-12-02T17:00:00Z"; // Wednesday noon: no cut-off
    expect(await retry()).toContain("<Pay");
    process.env.HUP_CALENDAR_NOW = (await insideCutoff()).toISOString();
    const cut = await retry();
    expect(cut).not.toContain("<Pay");
    expect(cut).toContain("<Hangup");
    delete process.env.STRIPE_PHONE_PAY_MODE;
  });
});

describe("deep check 0600 M69, item 5: the closed-day offer never books today after the same-day cut-off", () => {
  it("Friday after chatzos, asking for Shabbes: no 'get it Friday' offer (Friday is closed for today's bookings)", async () => {
    // Friday Dec 18, 2026 at 1:30 PM ET: past chatzos (the Friday same-day cut-off), before the Shabbes cut-off
    const at = new Date("2026-12-18T18:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    process.env.HUP_CALENDAR_NOW = at.toISOString();
    try {
      await db.insert(schema.callSessions).values({ callSid: "CAm69c5", fromNumber: FROM, data: {} as never });
      const twiml = await call("CAm69c5", "date-heard", { Digits: "1219" }, { p: String(productId) });
      expect(twiml).not.toContain("closed-offer");
      expect(twiml).toMatch(/\/date\?/); // back to the date step for another date
      // control: the same ask on Thursday morning gets the offer (Friday is still open then)
      const thu = new Date("2026-12-17T15:00:00Z");
      vi.setSystemTime(thu);
      process.env.HUP_CALENDAR_NOW = thu.toISOString();
      expect(await call("CAm69c5", "date-heard", { Digits: "1219" }, { p: String(productId) })).toContain("closed-offer");
    } finally {
      vi.useRealTimers();
    }
  });
});

const callFrom = (from: string, sid: string, action: string, body: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(), body: { CallSid: sid, ...body }, callSid: sid, from });

/** An earlier call from this number that left one rental day in the cart. */
async function earlierCart(from: string, sid: string, date: string, status: "HOLD" | "CANCELLED", data: Record<string, unknown>, startedAt: Date) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status, channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 15000, holdExpiresAt: status === "HOLD" ? new Date(Date.now() + 6 * 3600_000) : null, callSid: sid } as typeof schema.orders.$inferInsert)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty: 1, unitPriceCents: 15000 } as typeof schema.orderItems.$inferInsert);
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: from, status: "completed", startedAt, data: { cartLeft: [o.id], ...data } as never });
  return o.id;
}

describe("deep check 0600 M69, item 6: a cart saved before Shabbes survives a call during Shabbes", () => {
  it("the newest earlier call had no cart (a Shabbes call): welcome back still offers the saved, still-held cart", async () => {
    const from = "+18455550161";
    const h = (n: number) => new Date(Date.now() - n * 3600_000);
    await earlierCart(from, "CAm69s1", "2026-12-20", "HOLD", { shabbesSaved: new Date(Date.now() + 6 * 3600_000).toISOString() }, h(20));
    await db.insert(schema.callSessions).values({ callSid: "CAm69s2", fromNumber: from, status: "completed", startedAt: h(10), data: {} as never }); // the Shabbes call
    await callFrom(from, "CAm69s3", "incoming");
    expect(await callFrom(from, "CAm69s3", "book")).toContain("/resume");
  });
  it("control: with no saved cart, a call with no cart in between means no welcome back", async () => {
    const from = "+18455550162";
    const h = (n: number) => new Date(Date.now() - n * 3600_000);
    await earlierCart(from, "CAm69s4", "2026-12-20", "CANCELLED", {}, h(20));
    await db.insert(schema.callSessions).values({ callSid: "CAm69s5", fromNumber: from, status: "completed", startedAt: h(10), data: {} as never });
    await callFrom(from, "CAm69s6", "incoming");
    expect(await callFrom(from, "CAm69s6", "book")).not.toContain("/resume");
  });
});

describe("deep check 0600 M69, item 8: welcome back leaves out days that can no longer be booked", () => {
  it("after the 3:30 PM same-day cut-off, a released cart for today is not offered; one for tomorrow is", async () => {
    const at = new Date("2026-12-15T21:00:00Z"); // Tuesday Dec 15, 2026, 4:00 PM ET
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    process.env.HUP_CALENDAR_NOW = at.toISOString();
    try {
      const h = (n: number) => new Date(at.getTime() - n * 3600_000);
      await earlierCart("+18455550163", "CAm69t1", "2026-12-15", "CANCELLED", {}, h(3));
      await callFrom("+18455550163", "CAm69t2", "incoming");
      expect(await callFrom("+18455550163", "CAm69t2", "book")).not.toContain("/resume");
      await earlierCart("+18455550164", "CAm69t3", "2026-12-16", "CANCELLED", {}, h(3));
      await callFrom("+18455550164", "CAm69t4", "incoming");
      expect(await callFrom("+18455550164", "CAm69t4", "book")).toContain("/resume");
    } finally {
      vi.useRealTimers();
    }
  });
});
