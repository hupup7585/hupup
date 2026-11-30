import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* dc1130 proof: a Sola sale found later by the safety net / sweep (its webhook never came) is booked in Bookkeeping on
   the day it was FOUND, not the day the card was charged: a sale at 11:50 PM Nov 30 found at 12:10 AM Dec 1 lands in
   December (wrong day, wrong month, wrong sales-tax period). */
const h = vi.hoisted(() => ({ rows: [] as Record<string, string>[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { sweepSolaSales } from "@/lib/sola-sweep";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T05:10:00Z")); // Dec 1, 12:10 AM ET
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test-key";
  process.env.ADMIN_EMAIL = "owner@example.com";
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ xResult: "S", xReportData: h.rows }), { headers: { "Content-Type": "application/json" } }));
});
afterAll(() => vi.useRealTimers());

describe("Deep check Nov 30 W: money found by the Sola sweep is booked on the day it was charged", () => {
  it("sale Nov 30, 11:50 PM ET, found Dec 1, 12:10 AM: the income entry is dated 2026-11-30", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Cat", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-08-10", pickupDate: "2027-08-11", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, deliveryZone: "area", deliveryFeeCents: 1500, taxPercent: "8.125", taxCents: 1747, totalCents: 23247, holdExpiresAt: new Date(Date.now() + 600_000), linkHoldKind: "admin" } as never)
      .returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    h.rows = [{ xRefNum: "LATE-1", xAmount: "232.47", xEnteredDate: "2026-11-30 23:50:00", xInvoice: invoiceFor(o.id), xResponseResult: "Approved", xCommand: "cc:sale" }];
    const r = await sweepSolaSales("test");
    expect(r.recorded).toEqual([o.id]);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].paidCents).toBe(23247);
    const entries = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id))).filter((b) => b.kind === "income");
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.map((e) => e.entryDate)).toEqual(entries.map(() => "2026-11-30"));
  });
});
