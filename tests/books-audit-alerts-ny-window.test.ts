import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026): the Owner's alerts look back from midnight New York time. The window began at midnight
   UTC, so a failed refund from the evening before (New York) was listed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { booksAlerts } from "@/lib/books-alerts";

describe("Books audit: alert window in New York time", () => {
  it("a failed refund at 9 PM the evening before the window is left out; one just after midnight is in", async () => {
    await saveSetting("booksAlertsOver", "1000");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-10", pickupDate: "2026-12-10", subtotalCents: 1000, totalCents: 1000, paidCents: 1000 }).returning();
    const refund = (at: string, cents: number) => db.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: cents, status: "failed", source: "admin", provider: "sola", createdAt: new Date(at) } as never);
    await refund("2026-11-26T02:00:00Z", 111); // Wednesday Nov 25, 9 PM in New York: before the 7 days
    await refund("2026-11-26T05:30:00Z", 222); // Thursday Nov 26, 12:30 AM in New York: inside
    const a = (await booksAlerts("2026-12-03"))!.filter((x) => x.kind === "refund_failed");
    expect(a.map((x) => x.cents)).toEqual([222]);
    expect(a[0].date).toBe("2026-11-26");
  });
});
