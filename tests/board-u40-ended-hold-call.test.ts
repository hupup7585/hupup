import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Board U40 (05:58 deep check, fixed on claude/magical-thompson-0qdmwj): whole simulated calls for the ended cart hold.
 * The caller adds the Soft Hop; while the cart sits, its hold ends (it stops counting) and the next key press comes in:
 * (a) another customer booked every Soft Hop for that day meanwhile: the key press does not bring the cart back;
 * (b) still free: the cart is held again, as before (Abraham's box 30 rule: pressing keys keeps the cart).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

// one Soft Hop on a Tuesday (Jan 19 for (a), Jan 26 for (b): (a) books every unit of the 19th), then key 0 (the cart) after "Successfully added"
const keys = (mmdd: string) => ["1", "1", "1", null, "1", mmdd, "1", "0"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

const softHop = async () => (await db.select().from(schema.products).where(eq(schema.products.name, "Soft Hop")))[0];
const cartOf = async (sid: string) => (await db.select().from(schema.orders).where(and(eq(schema.orders.callSid, sid), eq(schema.orders.status, "HOLD"))))[0];

/** At the key press after "Successfully added": the hold has ended (2 minutes ago); optionally someone books every unit. */
function endHoldBeforeKey(sid: string, takeAll: boolean) {
  return async (action: string) => {
    if (action !== "after-add") return;
    const o = await cartOf(sid);
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 2 * 60_000) }).where(eq(schema.orders.id, o.id));
    if (takeAll) {
      const p = await softHop();
      const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-19", pickupDate: "2027-01-20" }).returning();
      await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: p.quantity, unitPriceCents: p.priceCents });
    }
  };
}

describe("U40 whole calls: a key press after the cart's hold ended", () => {
  it("(a) every Soft Hop was booked by someone else meanwhile: the cart is not brought back", async () => {
    const r = await simulateCall({ sid: "CAu40a", from: "+18455580040", keys: keys("0119"), before: endHoldBeforeKey("CAu40a", true), endCall: false });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(r.steps.flatMap((s) => s.said).join(" "), transcript(r)).toContain("Successfully added to your cart: 1 Soft Hop.");
    const o = await cartOf("CAu40a");
    expect(o, "the cart row stays for the hold check and the tidy-up").toBeTruthy();
    expect(o.holdExpiresAt!.getTime()).toBeLessThan(Date.now()); // not renewed over another customer's booking
  });
  it("(b) still free: the key press holds the cart again (box 30, as before)", async () => {
    const r = await simulateCall({ sid: "CAu40b", from: "+18455580041", keys: keys("0126"), before: endHoldBeforeKey("CAu40b", false), endCall: false });
    expect(r.problems, transcript(r)).toEqual([]);
    const o = await cartOf("CAu40b");
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 5 * 60_000);
  });
});
