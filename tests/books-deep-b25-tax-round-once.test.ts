import { describe, expect, it, vi } from "vitest";

/* Books deep check B-25 (Dec 3, 2026): "Round Sales Tax Once per Booking" (Off to start). 3 days x $33.33 at 8.125%:
   each day rounds to $2.71 ($8.13 for the booking); once on the whole booking it is $8.12, the cent off the first day.
   Paid days, different rates and custom services keep each day's own rounding; running it again changes nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { roundGroupTaxOnce } from "@/lib/order-pricing";
import { booksOption } from "@/lib/books-options";

let gid = 100;
const booking = async (n = 3, extra: Partial<typeof schema.orders.$inferInsert>[] = []) => {
  const g = ++gid;
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const d = `2027-08-0${i + 2}`;
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: d, pickupDate: d, paymentGroupId: g, subtotalCents: 3333, deliveryFeeCents: 0, taxPercent: "8.125", taxCents: 271, totalCents: 3604, ...(extra[i] ?? {}) }).returning();
    ids.push(o.id);
  }
  return { g, ids };
};
const taxes = async (ids: number[]) => Promise.all(ids.map(async (id) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0])).then((r) => r.map((o) => [o.taxCents, o.totalCents]));

describe("sales tax rounded once per booking", () => {
  it("Off is today's: the option starts empty", () => {
    expect(booksOption({}, "taxRoundPerBooking")).toBe("");
  });

  it("On: one rounding for the booking, the leftover cent on the first day; again changes nothing", async () => {
    const { g, ids } = await booking();
    expect(await roundGroupTaxOnce(g)).toBe(true);
    expect(await taxes(ids)).toEqual([[270, 3603], [271, 3604], [271, 3604]]);
    expect(await roundGroupTaxOnce(g)).toBe(false);
  });

  it("a paid day, a different rate or custom services: each day keeps its own rounding", async () => {
    for (const extra of [[{ paidCents: 3604 }], [{}, { taxPercent: "7" }], [{}, {}, { servicesCents: 500 }]]) {
      const { g, ids } = await booking(3, extra);
      expect(await roundGroupTaxOnce(g)).toBe(false);
      expect((await taxes(ids)).map((t) => t[0])).toEqual([271, 271, 271]);
    }
  });
});
