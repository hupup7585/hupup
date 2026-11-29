import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V39-5 (decision 38, live since 4:10 PM): until 4:10 PM the phone offered Friday plus
   Mutze Shabbes (1.5 days) on Chanukah Fridays. Such a booking saved before (Dec 4 or Dec 11, 2026, picked up Sunday)
   became 2 full days at its next total refresh (a staff edit), so a paid customer suddenly owed more. It keeps the price
   it was booked at; a new Chanukah Friday to Sunday is 2 days as decided. */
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
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { OFFER_NOTES } from "@/lib/offers";


beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-12-01T17:00:00Z")); // Wednesday noon, New York (Dec 24 and Jan 15 within 3 months)
  process.env.HUP_CALENDAR_NOW = "2027-12-01T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("V39-5 a Chanukah Friday to Sunday booked before decision 38", () => {
  it("saved as Friday plus Mutze Shabbes: a total refresh keeps its 1.5 days ($247.50); a new one is 2 days ($330)", async () => {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.name, "Soft Hop"));
    const { refreshOrderTotals } = await import("@/lib/orders");
    const mk = async (note: string | null) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-12-24", pickupDate: "2027-12-26", subtotalCents: 0, offerNote: note } as never).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: p.priceCents });
      await refreshOrderTotals(o.id);
      return (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    };
    const old = await mk(OFFER_NOTES.friMutze);
    expect([old.subtotalCents, old.offerNote]).toEqual([24750, OFFER_NOTES.friMutze]);
    const fresh = await mk(null);
    expect([fresh.subtotalCents, fresh.offerNote]).toEqual([33000, "Closed day: 2 days"]);
  });
});
