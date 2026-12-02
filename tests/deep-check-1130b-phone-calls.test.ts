import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET (deep-check column, phone only): whole simulated calls for this check's phone fixes.
 * B2: Erev Shvi'i shel Pesach, Tue Apr 27, 2027 (a weekday Yom Tov, no Shabbos next to it). The caller adds a Soft Hop
 *     for May 3; the cut-off starts while they are on box 25; pressing 0 saves the cart until one hour after Yom Tov and
 *     plays the closed greeting (the Yom Tov line still waits for Abraham), then the greeting's next step (closed-key)
 *     ran keepCartHeld, which cut the hold back to 15 minutes; the caller leaves a message and hangs up at the voicemail
 *     options: the items were free for others over Yom Tov.
 * B14: cart, star (box 25, keep shopping only), a wrong key: the same keep-shopping version again, never
 *     "Successfully added to your cart" when nothing was added. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { getSettings } from "@/lib/settings";
import { checkBookable } from "@/lib/availability";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2027-04-27T16:00:00Z"));
  await seedPhoneCatalog();
});
const ADD_SOFT_HOP_MAY_3 = ["1", "1", "1", null, "1", "0503", "1"];

describe("B2: a cart saved at a weekday Yom Tov cut-off stays saved through Yom Tov", () => {
  it("whole call: the cut-off during box 25, the closed greeting and its next step; the hold still runs to after Yom Tov", async () => {
    const s = (await getSettings()) as never;
    const candles = erevCandleLighting("2027-04-27", s)!;
    at(new Date(candles.getTime() - 14 * 60_000)); // the cart is held 15 minutes from the last key: the cut-off comes within that
    const call = await simulateCall({ sid: "CAb2yt", from: "+18455550821", keys: [...ADD_SOFT_HOP_MAY_3, "0", null], before: (a) => at(a === "after-add" ? new Date(candles.getTime() - 30_000) : new Date(Date.now() + 8000)) });
    expect(call.problems, transcript(call)).toEqual([]);
    // since the closing line (Abraham, Dec 1, 2026): the Yom Tov closing line, then the call ends
    expect(call.steps.some((x) => x.said.join(" ").includes("closing soon for Yom Tov")), transcript(call)).toBe(true);
    const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    const opens = bookingLock(candles, s).opensAt!;
    expect(o.status, transcript(call)).toBe("HOLD");
    expect(o.holdExpiresAt!.getTime(), transcript(call)).toBe(opens.getTime() - 2 * 60_000 + 121 * 60_000);
    // Yom Tov afternoon: the Soft Hop is still held for this caller
    at(new Date(candles.getTime() + 20 * 3600_000));
    expect(await checkBookable(o.id ? (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)))[0].productId : 0, 1, "2027-05-03")).toBe(0);
  });
});

describe("B14: a wrong key on the keep-shopping box 25", () => {
  it("whole call: cart, star, 5: not valid, then the keep-shopping lines without 'Successfully added'", async () => {
    at(new Date("2027-05-10T15:00:00Z")); // Monday 11 AM
    const call = await simulateCall({ sid: "CAb14call", from: "+18455550822", keys: [...ADD_SOFT_HOP_MAY_3.slice(0, 5), "0517", "1", "0", "*", "5"], before: () => at(new Date(Date.now() + 8000)) });
    expect(call.problems, transcript(call)).toEqual([]);
    const wrong = call.steps.findIndex((x) => x.action.startsWith("after-add") && x.body.Digits === "5");
    expect(wrong, transcript(call)).toBeGreaterThan(0);
    const next = call.steps.slice(wrong).find((x) => x.action === "added-menu" && x.said.length);
    expect(next, transcript(call)).toBeTruthy();
    expect(next!.query).toContain("n=1");
    expect(next!.said.join(" ")).not.toContain("Successfully added");
  });
});

describe("B1: a card try that could not be confirmed, then the Shabbos cut-off", () => {
  it("whole call: checkout, a card try not confirmed, the cut-off: the booking goes to Needs attention and is never cancelled after Shabbos", async () => {
    const { releaseExpired } = await import("@/lib/orders");
    const s = (await getSettings()) as never;
    const candles = erevCandleLighting("2027-05-14", s)!; // Friday, May 14, 2027
    at(new Date(candles.getTime() - 14 * 60_000)); // the booking's hold (15 minutes) still runs at the cut-off
    const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
    let tried = false;
    const call = await simulateCall({
      sid: "CAb1call",
      from: "+18455550823",
      keys: ["1", "1", "1", null, "1", "0517", "1", ...CHECKOUT, "1", "1"],
      before: async (a) => {
        // box 141 (payment link): a card try on this call earlier could not be confirmed (box 147); then the cut-off
        if (a.startsWith("paylink-choice") && !tried) {
          tried = true;
          const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
          await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: "CAb1call", amountCents: o.totalCents ?? 0, result: "unclear", unclearRefs: "R9", startedAt: new Date(Date.now() - 3 * 60_000), endedAt: new Date(Date.now() - 2 * 60_000) });
          at(new Date(candles.getTime() - 30_000)); // the cut-off: 1 minute before candle lighting since Dec 1
        } else at(new Date(Date.now() + 8000));
      },
    });
    expect(call.problems, transcript(call)).toEqual([]);
    expect(tried, transcript(call)).toBe(true);
    const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    expect(o.status, transcript(call)).toBe("NEEDS_ATTENTION");
    // after Shabbos the tidy-up runs: the booking (maybe charged) is never cancelled or its items freed
    at(new Date(candles.getTime() + 30 * 3600_000));
    await releaseExpired();
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].status).toBe("NEEDS_ATTENTION");
  });
});

describe("B33: the Shabbos cut-off during welcome back", () => {
  it("whole calls: old items not yet added are saved with the rest, and offered again after Shabbos", async () => {
    const s = (await getSettings()) as never;
    const from = "+18455550833";
    at(new Date("2026-12-17T16:00:00Z")); // Thursday 11 AM
    // call 1: a Soft Hop for Dec 28 and a Sunlight Spot for Dec 31, then the caller hangs up with the cart
    const one = await simulateCall({ sid: "CAb33a", from, keys: ["1", "1", "1", null, "1", "1228", "1", "2", "1231", "1", "1", "2", "1"], before: () => at(new Date(Date.now() + 8000)) });
    expect(one.problems, transcript(one)).toEqual([]);
    const candles = erevCandleLighting("2026-12-18", s)!;
    at(new Date(candles.getTime() - 3 * 60_000));
    // call 2: welcome back, add the first old item; the cut-off starts before the second is added
    const two = await simulateCall({ sid: "CAb33b", from, keys: ["1", "1", "0"], before: (a) => at(a.startsWith("resume-added-choice") ? new Date(candles.getTime() - 30_000) : new Date(Date.now() + 8000)) });
    expect(two.problems, transcript(two)).toEqual([]);
    expect(two.steps.some((x) => x.said.join(" ").includes("Your order is reserved for you")), transcript(two)).toBe(true);
    const until = new Date(bookingLock(candles, s).opensAt!.getTime() - 2 * 60_000 + 121 * 60_000).getTime();
    const held = (await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb33b"))).concat(await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb33a")));
    const live = held.filter((o) => o.status === "HOLD");
    expect(live.map((o) => o.eventDate).sort(), transcript(two)).toEqual(["2026-12-28", "2026-12-31"]);
    expect(live.every((o) => o.holdExpiresAt!.getTime() === until), transcript(two)).toBe(true);
    // Saturday night after Shabbos: the call-back line (Abraham, Dec 1, 2026); press 1 goes on with both held items
    at(new Date(until - 50 * 60_000));
    const three = await simulateCall({ sid: "CAb33c", from, keys: ["1"], before: () => at(new Date(Date.now() + 8000)) });
    const offer = three.steps.map((x) => x.said.join(" ")).join(" ");
    expect(offer, transcript(three)).toContain("We kept your order from before Shabbes reserved");
    expect(three.steps.some((x) => x.action.startsWith("finalize")), transcript(three)).toBe(true);
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb33b"))).concat(await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAb33a")));
    expect(after.filter((o) => o.status === "HOLD").map((o) => o.eventDate).sort(), transcript(three)).toEqual(["2026-12-28", "2026-12-31"]);
    // pressed 1, then hung up before paying: still held until the end time
    expect(after.every((o) => o.status !== "HOLD" || o.holdExpiresAt!.getTime() >= until), transcript(three)).toBe(true);
  });
});
