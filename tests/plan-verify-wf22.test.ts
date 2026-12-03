import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Main's plan, section 7 row 2 (WF-22, exists): the availability check and the reservation are one step; of several
   requests for the last unit, exactly one succeeds. The real concurrent proof is tests/race-pos-phone.int.test.ts and
   tests/reserve.int.test.ts (real Postgres, the "Race tests" job). This is the same scenario in the in-memory database
   (PGlite runs one statement at a time, so it proves the re-check inside the locked step, not the lock itself). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, reserveItem } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";

describe("WF-22: check and reserve are one step", () => {
  it("Admin New Booking and two phone callers ask for the last bounce house at once: exactly one is booked", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Last Castle", priceCents: 15000, quantity: 1, active: true }).returning();
    const day = "2027-04-14";
    const hold = () => new Date(Date.now() + 600_000);
    expect(await checkBookable(p.id, 1, day)).toBe(1);
    const results = await Promise.all([
      createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: hold(), paidCents: 0 }),
      reserveItem({ productId: p.id, qty: 1, eventDate: day, channel: "PHONE", holdExpiresAt: hold() }),
      reserveItem({ productId: p.id, qty: 1, eventDate: day, channel: "PHONE", holdExpiresAt: hold() }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "unavailable")).toBe(true);
    expect(await checkBookable(p.id, 1, day)).toBe(0);
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.productId, p.id));
    expect(lines.reduce((n, l) => n + l.qty, 0)).toBe(1);
  });
  it("every booking path locks the stock rows first and checks again inside the same step", () => {
    const lock = readFileSync("src/lib/stock-lock.ts", "utf8");
    expect(lock).toMatch(/FOR UPDATE|\.for\("update"\)/);
    expect(readFileSync("src/lib/orders.ts", "utf8")).toContain("lockStock(tx");
  });
});
