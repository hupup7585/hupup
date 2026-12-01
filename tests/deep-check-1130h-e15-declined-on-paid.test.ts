import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E15 (phone pay): the order was paid another way (pay link, Admin) while the caller was
   on Sola's line; the caller pressed star with no charge, and the phone try stamped "Declined" on the paid order in
   Admin and the orders sheet. A declined try never stamps a day already paid in full. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { paymentResultLabel, recordPaymentResult } from "@/lib/payment-result";

const mk = async (paid: number, total: number | null) =>
  (await db.insert(schema.orders).values({ status: paid >= (total ?? Infinity) ? "CONFIRMED" : "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-02", pickupDate: "2027-03-03", subtotalCents: 10000, totalCents: total, paidCents: paid }).returning())[0].id;
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("E15 a declined phone try on a paid order", () => {
  it("a day paid in full keeps its Paid result; an unpaid or part-paid day shows Declined", async () => {
    const paid = await mk(11000, 11000);
    await recordPaymentResult([paid], "approved", "1111", "R1");
    const unpaid = await mk(0, 11000);
    const part = await mk(5000, 11000);
    await recordPaymentResult([paid, unpaid, part], "declined", null, null);
    expect(paymentResultLabel(await row(paid))).toMatch(/^Paid /);
    expect((await row(unpaid)).paymentResult).toBe("declined");
    expect((await row(part)).paymentResult).toBe("declined");
  });
});
