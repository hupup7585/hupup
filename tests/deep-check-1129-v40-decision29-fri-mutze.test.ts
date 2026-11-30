import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V40 (check of decision 29, in the 6:10 PM batch): the price each add-on offer says is the
   price charged, also on a booking priced by its own rule: Friday plus Mutze Shabbes in Chol Hamoed (one and a half
   days). Whole simulated calls; the spoken ocean balls price must equal what the cart adds. */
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

describe("V40 decision 29 on a Friday plus Mutze Shabbes booking (Chol Hamoed)", () => {
  for (const [k, set] of [["1", "ocean_200"], ["3", "ocean_700"]] as const)
    it(`${set}: the price heard is what the cart adds`, async () => {
      const c = sid();
      const from = `+1845558${c.slice(-4)}`;
      const r = await simulateCall({ sid: c, from, keys: ["1", "1", "1", null, "1", "0414", "2", "9"], endCall: false, maxSteps: 60 });
      expect(r.problems, transcript(r)).toEqual([]);
      expect(heard(r), transcript(r)).toMatch(/Mutze Shabbes/);
      const price = spoken(r, set);
      const before = await subtotal(c);
      const r2 = await more(c, from, r, [k]);
      expect(r2.problems, transcript(r2)).toEqual([]);
      expect((await subtotal(c)) - before, `${set}: heard ${price}\n${transcript(r)}`).toBe(price);
    });
});
