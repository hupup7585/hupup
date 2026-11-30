import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "outside" }),
}));
vi.mock("@/lib/delivery-flat", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-flat")>()), bookingFlatDelivery: async () => ({ cents: 1500 }) }));
vi.mock("@/lib/order-pricing", async (orig) => ({ ...(await orig<typeof import("@/lib/order-pricing")>()), addressProblem: async () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";

let castle = 0;
// Deep check Nov 30 03:00 Z32 (W25 rest): the clock is pinned, so the Dec 15, 2026 booking is never "in the past"
// (from Dec 16 it failed and blocked every merge)
afterAll(() => vi.useRealTimers());
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
});

describe("Deep check Nov 30 W: New booking, tax exempt + cash taken now", () => {
  it("the saved order has no sales tax", async () => {
    const r = await createBookingAction({ name: "Yeshiva Office", email: "", deliveryTime: "", notes: "", termsVia: "phone", date: "2026-12-15", items: { [castle]: 1 }, phone: "845-555-0177", address: "12 Forest Road, Monroe, NY 10950", payment: "cash", amountPaid: "215.00", taxExempt: true, exemptNumber: "123456" } as never);
    expect(r.ok, r.message).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId!));
    
    expect(o.taxExempt).toBe(true);
    expect(o.taxCents).toBe(0);
    expect(o.totalCents).toBe(21500);
    expect(o.status).not.toBe("NEEDS_ATTENTION");
  });
});
