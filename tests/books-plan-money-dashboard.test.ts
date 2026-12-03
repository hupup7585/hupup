import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Website-First p5 (Books plan B4, N5; Dec 3, 2026): the money dashboard. Off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { dashboardOn, moneyDashboard } from "@/lib/money-dashboard";

describe("Books plan B4: money dashboard", () => {
  it("Off to start; On by Books Options", async () => {
    expect(await dashboardOn()).toBe(false);
    await saveSetting("booksMoneyDashboard", "on");
    expect(await dashboardOn()).toBe(true);
  });

  it("counts paid in full, partly paid, balances due, money held, refunds waiting and leaves cancelled bookings out", async () => {
    const o = (v: Partial<typeof schema.orders.$inferInsert>) => db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 10000, totalCents: 10000, paidCents: 0, ...v }).returning();
    const [full] = await o({ paidCents: 10000, eventDate: "2026-11-01", pickupDate: "2026-11-02" });
    await o({ paidCents: 4000 }); // partly paid, event after today
    await o({ paidCents: 0 }); // nothing paid
    await o({ status: "CANCELLED", paidCents: 5000 });
    await db.insert(schema.refundRequests).values({ orderId: full.id, paymentKey: "card:X", amountCents: 700, reason: "x" });
    const d = await moneyDashboard("2026-12-03");
    expect(d).toMatchObject({ paidFull: 1, paidFullCents: 10000, partly: 1, partlyCents: 4000, dueCents: 16000, heldCents: 4000, refundsWaiting: 1, refundsWaitingCents: 700, offlineTracking: false, payoutExceptions: 0 });
  });

  it("read only", () => {
    expect(readFileSync("src/lib/money-dashboard.ts", "utf8")).not.toMatch(/\.insert\(|\.update\(|\.delete\(|refundOrder|refundPayment/);
  });
});
