import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 28, 2026 S14: New booking's Thursday to Sunday is never applied in a Chanukah or Chol Hamoed week (no
   offers those weeks, Abraham, Nov 18, 2026), so a booking is never held to Monday at a one-day price. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createBookingAction, quoteAction } from "@/app/admin/(app)/pos/actions";
import { saveSetting } from "@/lib/settings";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

let castle = 0;
const base = { name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "" };
const book = (date: string) => createBookingAction({ ...base, date, items: { [castle]: 1 }, phone: "845-555-0144", address: "12 Forest Road, Monroe", payment: "later", thuSun: true });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 5, active: true }).returning())[0].id;
  await saveSetting("offerThuSunOn" as never, true as never);
  await saveSetting("holidayNoPromos" as never, true as never);
});

describe("deep check Nov 28 S14: Thursday to Sunday in New booking", () => {
  it("a plain Thursday (Dec 17, 2026): picked up Monday at 1.5 times (unchanged)", async () => {
    const r = await book("2026-12-17");
    expect(r.ok).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId!));
    expect(o.pickupDate).toBe("2026-12-21");
    expect(o.offerDiscountCents).toBeLessThan(0);
  });
  it("a Chanukah Thursday (Dec 10, 2026): the tick is ignored; normal pickup; the quote and the booking agree", async () => {
    const q = await quoteAction({ date: "2026-12-10", items: { [castle]: 1 }, phone: "845-555-0144", address: "12 Forest Road, Monroe", thuSun: true });
    const r = await book("2026-12-10");
    expect(r.ok).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId!));
    expect(o.pickupDate).not.toBe("2026-12-14");
    expect(o.totalCents).toBe(q!.totalCents);
  });
});
