import { describe, expect, it, vi } from "vitest";

/* Books deep check B-36 (Dec 3, 2026): money still to collect: every booking not cancelled with a balance due, by
   event date; holds totalled apart; the balance uses balanceDueCents (a refund added back to the balance counts). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";

const order = async (status: string, date: string, paid: number, again = 0) =>
  (await db.insert(schema.orders).values({ status: status as never, channel: "POS", eventDate: date, pickupDate: date, subtotalCents: 10_000, totalCents: 10_000, paidCents: paid, refundDueAgainCents: again }).returning())[0].id;

describe("money still to collect", () => {
  it("statuses in and out; holds apart; the balance as balanceDueCents", async () => {
    const R = await import("@/lib/books-reports");
    const base = await R.moneyToCollect();
    const confirmed = await order("CONFIRMED", "2027-09-03", 4_000);
    const pending = await order("PENDING_PAYMENT", "2027-09-01", 0);
    const attention = await order("NEEDS_ATTENTION", "2027-09-02", 0);
    const hold = await order("ON_HOLD", "2027-09-04", 0);
    await order("CANCELLED", "2027-09-05", 0);
    await order("HOLD_EXPIRED", "2027-09-05", 0);
    await order("DELIVERED", "2027-09-05", 10_000);
    const addedBack = await order("PICKED_UP", "2027-09-06", 10_000, 2_500);
    const c = await R.moneyToCollect();
    const mine = c.rows.filter((r) => !base.rows.some((b) => b.orderId === r.orderId));
    expect(mine.map((r) => [r.orderId, r.dueCents, r.onHold])).toEqual([
      [pending, 10_000, false],
      [attention, 10_000, false],
      [confirmed, 6_000, false],
      [hold, 10_000, true],
      [addedBack, 2_500, false],
    ]);
    expect(c.bookedCents - base.bookedCents).toBe(28_500);
    expect(c.onHoldCents - base.onHoldCents).toBe(10_000);
    const [sheet] = await R.buildBookReport("to-collect", "2027-01-01", "2027-12-31");
    expect(sheet.rows.at(-1)).toEqual(["Total on hold", null, null, null, c.onHoldCents / 100, null]);
  });
});
