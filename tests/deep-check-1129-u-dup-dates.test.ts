import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (M36 / S40 rest): Possible duplicates shows each record's first and last order as New
   York days. An order made Sat Nov 28 at 9 PM ET (Nov 29 02:00 UTC) is Nov 28, not Nov 29. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { findDuplicateCustomers } from "@/lib/duplicate-customers";

describe("Possible duplicates: first and last order dates (M36 / S40)", () => {
  it("an evening order shows the New York day", async () => {
    const ins = async (phone: string) => (await db.insert(schema.customers).values({ name: "Dup Test", phone }).returning())[0].id;
    const a = await ins("+18455550701");
    await ins("+18455550701");
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: a, eventDate: "2026-12-10", pickupDate: "2026-12-11", totalCents: 1000, createdAt: new Date("2026-11-29T02:00:00Z") });
    const g = (await findDuplicateCustomers()).find((x) => x.records.some((r) => r.id === a))!;
    const r = g.records.find((x) => x.id === a)! as unknown as { firstOrder?: string; first_order?: string; lastOrder?: string; last_order?: string };
    expect(r.firstOrder ?? r.first_order).toBe("2026-11-28");
    expect(r.lastOrder ?? r.last_order).toBe("2026-11-28");
  });
});
