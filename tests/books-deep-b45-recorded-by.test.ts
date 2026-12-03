import { describe, expect, it, vi } from "vitest";

/* Books deep check B-45 (Dec 3, 2026): who recorded each payment: the staff member for payments recorded by hand and
   card charges a staff member started; no one (automatic) for the pay page and the phone line. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

const order = async () => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-05-05", pickupDate: "2027-05-05", subtotalCents: 10_000, taxCents: 0, totalCents: 10_000, paidCents: 0 }).returning())[0].id;
const entry = async (orderId: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId)))[0];

describe("recorded by", () => {
  it("staff, a charge staff started, and automatic", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Yossi", phone: "+18455550170", role: "staff" } as never).returning();
    const byHand = await order();
    await B.recordBookingPayment(byHand, 10_000, "cash", null, "2027-05-05", { userId: u.id });
    expect((await entry(byHand)).createdBy).toBe(u.id);
    const started = await order();
    await db.insert(schema.auditLog).values({ userId: u.id, action: "order.staff_card_started", entityType: "order", entityId: String(started), after: {} });
    await B.recordBookingPayment(started, 10_000, "sola", "r1", "2027-05-05");
    expect((await entry(started)).createdBy).toBe(u.id);
    const online = await order();
    await B.recordBookingPayment(online, 10_000, "sola", "r2", "2027-05-05");
    expect((await entry(online)).createdBy).toBeNull();
    const R = await import("@/lib/books-reports");
    const [sheet] = await R.buildBookReport("payments-received", "2027-05-01", "2027-05-31");
    expect(sheet.header.at(-1)).toBe("Recorded by");
    const by = Object.fromEntries(sheet.rows.map((r) => [r[3], r.at(-1)]));
    expect(by).toMatchObject({ [byHand]: "Yossi", [started]: "Yossi", [online]: "Sola (online)" });
  });
});
