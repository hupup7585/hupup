import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 (phone work board, deep-check column 1): M48 verified on live by behaviour, not source text. Two
   callers at the same moment book items that share the one maze unit (the 6-gun maze and the 4-gun maze), and a third
   books the 6-gun maze too: exactly one maze booking wins, nothing is overbooked, and no booking fails with a database
   error (the old lock-order deadlock). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";

describe("M48 verify: one shared maze unit, bookings at the same moment", () => {
  it("6-gun maze and 4-gun maze at once: exactly one is held, the other is told it is taken", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", sortOrder: 1, active: true }).returning();
    const [m6, m4] = await db
      .insert(schema.products)
      .values([
        { categoryId: c.id, name: "Maze with 6 laser guns", priceCents: 45000, quantity: 1, active: true, stockGroup: "maze" },
        { categoryId: c.id, name: "Maze with 4 laser guns", priceCents: 38000, quantity: 1, active: true, stockGroup: "maze" },
      ])
      .returning();
    const hold = new Date(Date.now() + 600_000);
    const results = await Promise.all([
      reserveItem({ orderId: null, productId: m6.id, qty: 1, eventDate: "2027-05-05", channel: "PHONE", holdExpiresAt: hold, callSid: "CAm48a" }),
      reserveItem({ orderId: null, productId: m4.id, qty: 1, eventDate: "2027-05-05", channel: "PHONE", holdExpiresAt: hold, callSid: "CAm48b" }),
      reserveItem({ orderId: null, productId: m6.id, qty: 1, eventDate: "2027-05-05", channel: "PHONE", holdExpiresAt: hold, callSid: "CAm48c" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    for (const r of results.filter((x) => !x.ok)) expect(r).toMatchObject({ ok: false, reason: "unavailable" });
  });
});
