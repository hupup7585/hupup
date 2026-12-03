import { describe, expect, it, vi } from "vitest";

/* Q12 (built behind a Books Options choice with the accountant's tick; today stays): a booking's discount as its own
   line in the QuickBooks files. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { entriesBetween, qbDiscounts, qbSplits, quickbooksIif } from "@/lib/books-reports";

describe("Q12: QuickBooks discount lines", () => {
  it("off, or on without the accountant's tick: the files are exactly as before", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-11-10", pickupDate: "2026-11-11", subtotalCents: 8000, totalCents: 8000, paidCents: 8000, offerDiscountCents: 2000 } as never).returning();
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-01", kind: "income", party: "Cohen", amountCents: 3000, orderId: o.id, method: "card" },
      { entryDate: "2026-11-10", kind: "income", party: "Cohen", amountCents: 5000, orderId: o.id, method: "card" },
    ] as never);
    const ents = await entriesBetween("2026-11-01", "2026-11-30");
    const before = quickbooksIif(ents);
    expect((await qbDiscounts(ents)).size).toBe(0);
    await saveSetting("booksQbDiscountLines", "on");
    expect((await qbDiscounts(ents)).size).toBe(0); // no accountant tick yet
    expect(quickbooksIif(ents, undefined, await qbDiscounts(ents))).toBe(before);
  });

  it("on with the tick: the discount is on the first payment only, rentals at full price, the bank unchanged and balanced", async () => {
    await saveSetting("booksOptionsAccountantOk", "booksQbDiscountLines");
    const ents = await entriesBetween("2026-11-01", "2026-11-30");
    const d = await qbDiscounts(ents);
    expect([...d.values()]).toEqual([2000]);
    const first = ents.find((e) => d.has(e.id))!;
    expect(first.entryDate).toBe("2026-11-01");
    const s = qbSplits(first, undefined, 2000);
    expect(s.bankCents).toBe(3000);
    expect(s.lines).toEqual([{ account: "Rental Income", cents: -5000 }, { account: "Discounts Given", cents: 2000 }]);
    expect(s.bankCents + s.lines.reduce((t, l) => t + l.cents, 0)).toBe(0);
    // only the November file's first payment: a December file does not get the discount again
    expect((await qbDiscounts(await entriesBetween("2026-11-05", "2026-11-30"))).size).toBe(0);
    expect(quickbooksIif(ents, undefined, d)).toContain("Discounts Given\tCohen\t20.00");
  });
});
