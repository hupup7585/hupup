import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone audit 2 (Dec 1, 2026): welcome back with a Thursday kept to Sunday (Box 18 key 4, picked up Monday) on the
   last call. The old item comes back with its Monday pickup, but the Thursday was not remembered on the new call, so a
   new item for that Thursday became a second booking with the usual pickup (two deliveries and pickups, the new item
   never Thursday to Sunday). As a Friday kept for Mutze Shabbes (P3 / HU4), the Thursday now stays kept: one booking,
   one Monday pickup. Simulated calls (preview: the Thursday to Sunday lines wait for Abraham's OK on the live line). */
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
import { saveSetting } from "@/lib/settings";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
const tick = () => at(new Date(Date.now() + 8000));
const ordersOf = async (sid: string) => db.select().from(schema.orders).where(eq(schema.orders.callSid, sid)).orderBy(desc(schema.orders.id));
const itemsOf = async (orderId: number) => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId))).map((i) => i.productId).sort();

let soft = 0;
let blue = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  delete process.env.VERCEL_ENV; // preview
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2027-01-04T16:00:00Z"));
  await saveSetting("offerThuSunOn", true);
  const { byName } = await seedPhoneCatalog();
  soft = byName["Soft Hop"].id;
  blue = byName["Blue Bounce"].id;
});

describe("phone audit 2: welcome back keeps a Thursday kept to Sunday", () => {
  it("call 1: Soft Hop Thursday to Sunday (key 4); call 2: welcome back, then the Blue Bounce for that Thursday: one booking, picked up Monday", async () => {
    const from = "+18455551414";
    at(new Date("2027-01-04T16:00:00Z")); // Monday Jan 4
    const one = await simulateCall({ sid: "CAts1", from, keys: ["1", "1", "1", null, "1", "0114", "4", null], before: tick });
    expect(one.problems, transcript(one)).toEqual([]);
    const [first] = await ordersOf("CAts1");
    expect([first.eventDate, first.pickupDate], transcript(one)).toEqual(["2027-01-14", "2027-01-18"]);
    at(new Date("2027-01-05T16:00:00Z")); // the next day
    const two = await simulateCall({ sid: "CAts2", from, keys: ["1", "1", "1", "1", "3", "1", "1", null, "0"], before: tick });
    expect(two.problems, transcript(two)).toEqual([]);
    // call 2's own bookings for that Thursday (made after call 1's): one, with both items, picked up Monday
    const rows = (await db.select().from(schema.orders).where(eq(schema.orders.eventDate, "2027-01-14"))).filter((o) => o.id > first.id);
    const withItems = [];
    for (const o of rows) if ((await itemsOf(o.id)).length) withItems.push(o);
    expect(withItems.map((o) => [o.eventDate, o.pickupDate]), transcript(two)).toEqual([["2027-01-14", "2027-01-18"]]);
    expect(await itemsOf(withItems[0].id)).toEqual([soft, blue].sort());
    expect(transcript(two)).toContain("Your rental total is 525 dollars"); // both Thursday to Sunday (1.5 times 165 + 185)
  });
});
