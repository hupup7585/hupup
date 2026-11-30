import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 29 (Abraham, Sun Nov 29, 2026, 3:48 PM ET): every add-on offer the phone speaks says the REAL price charged
 * for that booking: one day = the Admin price; a two-day booking = one and a half times it (the same number the cart
 * charges). Laser tag second / third sets and the ocean balls 200 / 500 / 700 ("To add 200 balls for {price}, press
 * 1." ...), prices filled from Admin, never written in. The amount heard must equal the amount charged.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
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
function spoken(r: CallResult, key0: keyof typeof PROMPTS, full?: boolean) {
  // Abraham, Nov 30, 2026, 10:24 PM ET: a price charged in full says "for" (the "<line>_full" line), a discount "for only"
  const key = (full ? `${key0}_full` : key0) as keyof typeof PROMPTS;
  const [before, after] = PROMPTS[key].text.split("{price}");
  const all = heard(r);
  const i = all.lastIndexOf(before.trim());
  expect(i, `"${before}" not heard:\n${transcript(r)}`).toBeGreaterThan(-1);
  const rest = all.slice(i + before.trim().length);
  return cents(rest.slice(0, rest.indexOf(after.trim().slice(0, 8))));
}

describe("decision 29: the ocean balls price heard is the price charged", () => {
  // one balloon on Tuesday Jan 19, 2027; key 1 = that day only, key 2 = with Wednesday too (the two-day booking)
  for (const [label, dayKey, factor] of [["one day", "1", 1], ["two-day booking", "2", 1.5]] as const)
    for (const [k, set, admin] of [["1", "ocean_200", 1000], ["2", "ocean_500", 1500], ["3", "ocean_700", 2000]] as const)
      it(`${label}: ${set} says ${factor === 1 ? "the Admin price" : "one and a half times it"} and the cart charges exactly that`, async () => {
        const c = sid();
        const from = `+1845559${c.slice(-4)}`;
        const r = await simulateCall({ sid: c, from, keys: ["1", "1", "1", null, "1", "0119", dayKey, "9"], endCall: false, maxSteps: 60 });
        expect(r.problems, transcript(r)).toEqual([]);
        const price = spoken(r, set, factor === 1);
        expect(price, `${set} on a ${label}`).toBe(admin * factor);
        const before = await subtotal(c);
        const r2 = await more(c, from, r, [k]);
        expect(r2.problems, transcript(r2)).toEqual([]);
        expect(heard(r2), transcript(r2)).toMatch(/Successfully added to your cart: (1 )?\d00 ocean balls\./);
        expect((await subtotal(c)) - before, `${set}: heard ${price}`).toBe(price);
      });
  it("the words are Abraham's lines with the price filled in", () => {
    // Abraham, Nov 30, 2026, 10:19 and 10:24 PM ET: "for only" when the price is a discount, "for" at the full price
    expect(PROMPTS.ocean_200.text).toBe("To add 200 balls for only {price}, press 1.");
    expect(PROMPTS.ocean_500.text).toBe("To add 500 balls for only {price}, press 2.");
    expect(PROMPTS.ocean_700.text).toBe("To add 700 balls for only {price}, press 3.");
    expect(PROMPTS.ocean_200_full.text).toBe("To add 200 balls for {price}, press 1.");
    expect(PROMPTS.ocean_500_full.text).toBe("To add 500 balls for {price}, press 2.");
    expect(PROMPTS.ocean_700_full.text).toBe("To add 700 balls for {price}, press 3.");
  });
});

describe("decision 29 / U39: the laser set price heard is the price charged", () => {
  // the 6 laser guns (key 3) on Monday Feb 1, 2027; key 1 = that day only, key 2 = with Tuesday too
  for (const [label, dayKey, factor] of [["one day", "1", 1], ["two-day booking", "2", 1.5]] as const) {
    it(`${label}: second six-pack ${factor === 1 ? "$110" : "$165"}, third at half price, each exactly what the cart adds`, async () => {
      const c = sid();
      const from = `+1845559${c.slice(-4)}`;
      const r = await simulateCall({ sid: c, from, keys: ["1", "2", "3", null, "1", "0201", dayKey], endCall: false, maxSteps: 60 });
      expect(r.problems, transcript(r)).toEqual([]);
      const second = spoken(r, "lset_nomaze_second_6", factor === 1);
      expect(second).toBe(11000 * factor);
      let before = await subtotal(c);
      const r2 = await more(c, from, r, ["9"]);
      expect(r2.problems, transcript(r2)).toEqual([]);
      expect((await subtotal(c)) - before, "second set").toBe(second);
      const third = spoken(r2, "lset_nomaze_third_6");
      expect(third).toBe(5500 * factor);
      before = await subtotal(c);
      const r3 = await more(c, from, r2, ["9"]);
      expect(r3.problems, transcript(r3)).toEqual([]);
      expect((await subtotal(c)) - before, "third set").toBe(third);
    });
  }
  it("no laser line has a written-in price any more", () => {
    for (const [k, d] of Object.entries(PROMPTS)) if (k.startsWith("lset_")) expect(d.text, k).not.toMatch(/\$\d/);
  });
});
