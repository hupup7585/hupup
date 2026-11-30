import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { kpis } from "@/lib/admin-queries";

describe("Deep check Nov 30 W: Dashboard Awaiting payment and a partly paid booking (order 1096 / V43 state)", () => {
  it("counts the partly paid booking whose link hold ended, at its balance", async () => {
    const [cu] = await db.insert(schema.customers).values({ name: "Deposit", phone: "+18455550991" }).returning();
    // $300 booking, $100 deposit by Charge card now (Payment pending, money on it), the later link's 25 minutes ran out
    await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 30000, totalCents: 30000, paidCents: 10000, holdExpiresAt: new Date(Date.now() - 60_000), linkHoldKind: "admin" } as never);
    const k = await kpis("2026-12-01", "2026-12-31");
    expect(k.pendingCount).toBe(1);
    expect(k.pendingCents).toBe(20000);
  });
});
