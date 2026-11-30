import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:17, 10:19 and 10:24 PM ET: the laser and ocean balls price lines are split as "...for only"
 * + price + "press N." when the price is a discount (the 50% second day, half price, the maze price) and "...for" +
 * price when the item is charged its full price; the whole old recording ("To add 200 balls for $10, press 1.") keeps
 * playing while the price equals the price it was recorded with. Whole simulated calls.
 *
 * (Set-up copied from decision-29-addon-prices.) Decision 29 (Abraham, Sun Nov 29, 2026, 3:48 PM ET): every add-on offer the phone speaks says the REAL price charged
 * for that booking: one day = the Admin price; a two-day booking = one and a half times it (the same number the cart
 * charges). Laser tag second / third sets and the ocean balls 200 / 500 / 700 ("To add 200 balls for {price}, press
 * 1." ...), prices filled from Admin, never written in. The amount heard must equal the amount charged.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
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
const sid = () => `CA30${String(++n).padStart(4, "0")}`;
const subtotal = async (callSid: string) => {
  const s = (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)))[0];
  const ids = ((s?.data as { dayOrderIds?: number[] } | null)?.dayOrderIds ?? []).concat(s?.orderId ? [s.orderId] : []);
  const os = ids.length ? await db.select().from(schema.orders).where(inArray(schema.orders.id, [...new Set(ids)])) : [];
  return os.reduce((t, o) => t + (o.subtotalCents ?? 0), 0);
};

async function upload(key: string, wording: string) {
  const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: key, source: "upload", fileName: `${key}.mp3`, contentType: "audio/mpeg", sizeBytes: 10, wording, complete: true }).returning();
  await db.insert(schema.voicePrompts).values({ key, recordingId: rec.id }).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: rec.id } });
  return rec.id;
}
const xml = (r: CallResult) => r.steps.map((s) => s.xml).join("\n");

describe("price lines: whole recording at the recorded price, else 'for' / 'for only' + the price", () => {
  it("no recording: one day says 'for 10 dollars' (full price), the two-day booking 'for only 15 dollars'", async () => {
    const one = await simulateCall({ sid: sid(), from: "+18455590001", keys: ["1", "1", "1", null, "1", "0119", "1", "9"], endCall: false, maxSteps: 60 });
    expect(one.problems, transcript(one)).toEqual([]);
    expect(heard(one)).toContain("To add 200 balls for 10 dollars, press 1.");
    expect(heard(one)).not.toContain("200 balls for only");
    const two = await simulateCall({ sid: sid(), from: "+18455590002", keys: ["1", "1", "1", null, "1", "0126", "2", "9"], endCall: false, maxSteps: 60 });
    expect(two.problems, transcript(two)).toEqual([]);
    expect(heard(two)).toContain("To add 200 balls for only 15 dollars, press 1.");
  });

  it("the whole $10 recording plays on a one-day booking ($10) and not on the two-day booking ($15)", async () => {
    const id = await upload("ocean_200", "To add 200 balls for $10, press 1.");
    const one = await simulateCall({ sid: sid(), from: "+18455590003", keys: ["1", "1", "1", null, "1", "0202", "1", "9"], endCall: false, maxSteps: 60 });
    expect(one.problems, transcript(one)).toEqual([]);
    expect(xml(one)).toContain(`/api/voice-audio/prompt/${id}?`);
    expect(heard(one)).not.toContain("To add 200 balls for");
    const two = await simulateCall({ sid: sid(), from: "+18455590004", keys: ["1", "1", "1", null, "1", "0209", "2", "9"], endCall: false, maxSteps: 60 });
    expect(two.problems, transcript(two)).toEqual([]);
    expect(xml(two)).not.toContain(`/api/voice-audio/prompt/${id}?`);
    expect(heard(two)).toContain("To add 200 balls for only 15 dollars, press 1.");
    // the price changed in Admin to $12: the $10 recording no longer plays on a one-day booking
    await db.update(schema.products).set({ priceCents: 1200 }).where(eq(schema.products.name, "200 ocean balls"));
    const changed = await simulateCall({ sid: sid(), from: "+18455590005", keys: ["1", "1", "1", null, "1", "0216", "1", "9"], endCall: false, maxSteps: 60 });
    expect(xml(changed)).not.toContain(`/api/voice-audio/prompt/${id}?`);
    expect(heard(changed)).toContain("To add 200 balls for 12 dollars, press 1.");
    await db.update(schema.products).set({ priceCents: 1000 }).where(eq(schema.products.name, "200 ocean balls"));
  });

  it("the slots: each price line has a full-price twin sharing its last piece", async () => {
    const { allSlots } = await import("@/lib/recording-slots");
    const keys = allSlots([], {}, []).map((s) => s.key);
    for (const k of ["ocean_200", "lset_nomaze_second_6", "lset_maze_third_no4"]) {
      expect(keys).toContain(`${k}#1`);
      expect(keys).toContain(`${k}_full#1`);
      expect(keys).not.toContain(`${k}_full#2`); // shares "press N." with the "only" line
    }
  });
});
