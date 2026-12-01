import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 30, 2026 17:58 D3: the Dashboard's "Upcoming orders" card took the 8 open orders furthest off (the
   list sorts newest date first before its limit), so this week's deliveries dropped off it. Now the next 8, soonest first. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { listOrders } from "@/lib/admin-queries";

const dates: string[] = [];
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Week Customer", phone: "+18455550931" }).returning();
  for (let i = 1; i <= 12; i++) {
    const d = addDays("2026-11-30", 7 * i);
    dates.push(d);
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: d, pickupDate: d, subtotalCents: 10000 });
  }
});

describe("D3 Dashboard upcoming orders", () => {
  it("the card's query lists the next 8 open orders, soonest first", async () => {
    const r = await listOrders({ status: "OPEN", from: "2026-11-30", limit: 8, soonestFirst: true });
    expect(r.map((o) => o.event_date)).toEqual(dates.slice(0, 8));
  });
  it("the Orders page keeps newest first", async () => {
    const r = await listOrders({ status: "OPEN", from: "2026-11-30", limit: 8 });
    expect(r[0].event_date).toBe(dates[11]);
  });
  it("the Dashboard asks for soonest first", () => {
    const src = readFileSync("src/app/admin/(app)/page.tsx", "utf8");
    expect(src).toMatch(/listOrders\(\{ status: "OPEN", from: today, limit: 8, soonestFirst: true \}\)/);
  });
});
