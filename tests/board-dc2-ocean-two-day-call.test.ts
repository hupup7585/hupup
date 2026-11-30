import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Board, deep-check item 2 (second call), moved to the Admin session (the deep-check session silent since 06:30 UTC):
 * ocean balls on a two-day booking, as a whole simulated call through checkout to the payment link (tests only).
 */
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
import { OCEAN_SECOND_DAY_LIVE } from "@/lib/second-day";

const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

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

describe("ocean balls on a two-day booking, through checkout", () => {
  it("balloon for two days (key 2), ocean balls (key 9, 200 balls), checkout, payment link by text", async () => {
    const r = await simulateCall({
      sid: "CAocean2",
      from: "+18455580001",
      keys: ["1", "1", "1", null, "1", "0119", "2", "9", "1", "0", ...CHECKOUT, "1", "1", null, null],
      before: () => {
        vi.setSystemTime(new Date(Date.now() + 8000));
        process.env.HUP_CALENDAR_NOW = new Date().toISOString();
      },
    });
    expect(r.problems, transcript(r)).toEqual([]);
    const heard = r.steps.flatMap((s) => s.said).join(" ");
    expect(heard, transcript(r)).toContain("Successfully added to your cart: 200 ocean balls.");
    expect(heard).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAocean2"));
    expect(o.status).toBe("PENDING_PAYMENT");
    // two days: delivered Tuesday, picked up Thursday morning; both items on the one booking
    expect(o.eventDate).toBe("2027-01-19");
    expect(o.pickupDate).toBe("2027-01-21");
    const lines = await db.select({ name: schema.products.name, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, o.id));
    expect(lines.map((l) => l.name).sort()).toEqual(expect.arrayContaining(["Soft Hop"]));
    expect(lines.some((l) => /ocean/i.test(l.name) || /200/.test(l.name))).toBe(true);
    // the second day at half price: the balloon, and the ocean balls too once decision 29 turns OCEAN_SECOND_DAY_LIVE on
    const half = (re: RegExp) => lines.filter((l) => re.test(l.name)).reduce((t, l) => t + Math.round((l.qty * l.unit) / 2), 0);
    expect(o.offerDiscountCents).toBe(-(half(/Soft Hop/) + (OCEAN_SECOND_DAY_LIVE ? half(/ocean/i) : 0)));
    expect(o.offerNote).toBe("Closed day: one and a half days"); // the next-day choice is priced as one and a half days
    // what the caller heard as the total is what the link charges
    const dollars = Math.floor(o.totalCents! / 100);
    const cents = o.totalCents! % 100;
    expect(heard).toContain(`Your total is ${dollars} dollars${cents ? ` and ${cents} cents` : ""}`);
  });
});
