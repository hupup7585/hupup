import { beforeAll, describe, expect, it, vi } from "vitest";
/* dc1130b proof: on a two-full-day booking the third laser set is still half price (2 x half = one full-day price),
   so the price charged is below the item's full price for the booking (2 x $110): item 21 says the "only" piece
   ("...for half price, only" + price). spPrice picks the "_full" piece because $110 % $110 === 0, so the caller
   hears "To add a third six-pack of laser guns for 110 dollars" (no "half price", no "only"). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq, inArray } from "drizzle-orm";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2028-04-04T16:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2028-04-04T16:00:00Z";
  await seedPhoneCatalog();
});
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");
const subtotal = async (callSid: string) => {
  const s = (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, callSid)))[0];
  const ids = ((s?.data as { dayOrderIds?: number[] } | null)?.dayOrderIds ?? []).concat(s?.orderId ? [s.orderId] : []);
  const os = ids.length ? await db.select().from(schema.orders).where(inArray(schema.orders.id, [...new Set(ids)])) : [];
  return os.reduce((t, o) => t + (o.subtotalCents ?? 0), 0);
};
async function more(callSid: string, from: string, r: CallResult, keys: (string | null)[]) {
  const last = [...r.steps].reverse().find((s) => /<Gather[^>]*action="([^"]+)"/.test(s.xml))!;
  const action = /<Gather[^>]*action="([^"]+)"/.exec(last.xml)![1].replace(/&amp;/g, "&").replace(/^.*\/api\/voice\//, "");
  const [a, q] = action.split("?");
  return simulateCall({ sid: callSid, from, keys, start: { action: a, query: q ?? "" }, endCall: false, maxSteps: 40 });
}

describe("Deep check Nov 30 (06:15 merge): dc1130b: third laser set on a two-full-day booking", () => {
  it("Friday plus Mutze Shabbes at 2 days: the third six-pack (half price, $110 for two days) keeps 'for half price, only'", async () => {
    await saveSetting("holidayFridayMutzeDays" as never, "2" as never);
    const c = "CADC0001";
    const from = "+18455570001";
    const r = await simulateCall({ sid: c, from, keys: ["1", "2", "3", null, "1", "0414", "2"], endCall: false, maxSteps: 60 });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(heard(r), transcript(r)).toContain("To add a second six-pack of laser guns for 220 dollars, press 9."); // 2 x $110: full price, right
    const r2 = await more(c, from, r, ["9"]);
    expect(r2.problems, transcript(r2)).toEqual([]);
    const before = await subtotal(c);
    const r3 = await more(c, from, r2, ["9"]);
    const charged = (await subtotal(c)) - before;
    console.log("third set charged", charged, "\nheard:", heard(r2).match(/To add a third[^.]*\./g));
    expect(charged).toBe(11000); // half of 2 x $110: below the booking's full price $220
    expect(heard(r2), transcript(r2)).toContain("To add a third six-pack of laser guns for half price, only 110 dollars, press 9.");
  });
});
