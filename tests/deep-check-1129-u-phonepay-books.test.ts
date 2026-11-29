import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58: a card payment by phone (Sola PhonePay) is booked as "sola_phonepay" ("Sola (phone)"),
   so it is matched to the Sola deposit; it was booked as "other" and never matched. A correction of it still works. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reverseEntry, recordBookingPayment } from "@/lib/books";

describe("phone card payments in Bookkeeping", () => {
  for (const m of ["sola_phonepay", "sola_phonepay_custom"]) {
    it(`${m} is booked as sola_phonepay and can be corrected`, async () => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-11-20", pickupDate: "2026-11-21", subtotalCents: 17000, taxCents: 1381, totalCents: 18381, paidCents: 18381, deliveryAddress: "5 Main St, Monroe" } as never).returning();
      await recordBookingPayment(o.id, 18381, m, `REF-${m}`, "2026-11-16");
      const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
      expect(e.method).toBe("sola_phonepay");
      await reverseEntry(e.id, "typed twice", null);
      const all = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
      expect(all).toHaveLength(2);
    });
  }
});
