import { describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M36 (Nov 28, 2026), the Admin parts: dates and times are New York's, never UTC's, so after
   7-8 PM ET nothing lands on the next day (Stripe tab range, Payments "Last updated", export and voicemail file names). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { localStamp, todayISO } from "@/lib/dates";
import { stripeBooks } from "@/lib/stripe-ops";

describe("M36: New York dates in Admin", () => {
  it("file name stamps: 8:30 PM ET on Nov 28 is Nov 28, not Nov 29", () => {
    const evening = new Date("2026-11-29T01:30:00Z");
    expect(localStamp(evening)).toBe("2026-11-28-20-30");
    expect(todayISO(evening)).toBe("2026-11-28");
    expect(localStamp(new Date("2026-07-04T04:05:00Z"))).toBe("2026-07-04-00-05"); // summer time, just after midnight
  });

  it("Stripe tab: a day's range is the New York day (an evening payment is on its own day, not the next)", async () => {
    const line = (id: string, at: string) => ({ id, type: "charge", amountCents: 1000, feeCents: 59, netCents: 941, happenedAt: new Date(at) });
    await db.insert(schema.stripeBalanceLines).values([
      line("txn_m36_late_28", "2026-11-29T04:30:00Z"), // Nov 28, 11:30 PM ET
      line("txn_m36_eve_29", "2026-11-30T02:00:00Z"), // Nov 29, 9 PM ET
      line("txn_m36_morn_29", "2026-11-29T14:00:00Z"), // Nov 29, 9 AM ET
    ]);
    await db.insert(schema.stripePayouts).values({ id: "po_m36", amountCents: 941, status: "paid", createdAt: new Date("2026-11-30T03:00:00Z") }); // Nov 29, 10 PM ET
    const { lines, payouts } = await stripeBooks("2026-11-29", "2026-11-29");
    expect(lines.map((l) => l.id).sort()).toEqual(["txn_m36_eve_29", "txn_m36_morn_29"]);
    expect(payouts.map((p) => p.id)).toEqual(["po_m36"]);
    expect((await stripeBooks("2026-11-28", "2026-11-28")).lines.map((l) => l.id)).toEqual(["txn_m36_late_28"]);
  });

  it('Payments report "Last updated" is New York time', async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-11-29", pickupDate: "2026-11-30", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, refundedCents: 0 }).returning();
    await db.update(schema.orders).set({ updatedAt: new Date("2026-11-29T01:30:00Z") }).where(eq(schema.orders.id, o.id));
    const { REPORTS } = await import("@/lib/reports");
    const [sheet] = await REPORTS.payments.build({});
    const row = sheet.rows.find((r) => String(r[0]).endsWith(String(o.id)))!;
    expect(row[sheet.header.indexOf("Last updated")]).toBe("2026-11-28 20:30");
  });

  it("Possible duplicates: an order's first and last order date are New York days", async () => {
    const { findDuplicateCustomers } = await import("@/lib/duplicate-customers");
    const [a] = await db.insert(schema.customers).values({ name: "M36 Tester", phone: "+18455550366" }).returning();
    const [b] = await db.insert(schema.customers).values({ name: "M36 Tester", phone: "+18455550366" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: a.id, eventDate: "2026-12-01", pickupDate: "2026-12-02", totalCents: 1000 }).returning();
    await db.update(schema.orders).set({ createdAt: new Date("2026-11-29T02:15:00Z") }).where(eq(schema.orders.id, o.id)); // Nov 28, 9:15 PM ET
    const g = (await findDuplicateCustomers()).find((x) => x.records.some((r) => r.id === a.id))!;
    const rec = g.records.find((r) => r.id === a.id)!;
    expect(rec.firstOrder).toBe("2026-11-28");
    expect(rec.lastOrder).toBe("2026-11-28");
    expect(g.records.some((r) => r.id === b.id)).toBe(true);
  });
});
