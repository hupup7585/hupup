import { describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M36 (Nov 28, 2026): Admin dates are New York dates, never UTC (after 7-8 PM ET, UTC is already tomorrow). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { localStamp } from "@/lib/dates";

// 9:30 PM Saturday Nov 28 in New York = 02:30 UTC Sunday Nov 29
const evening = new Date("2026-11-29T02:30:00Z");

describe("deep check 0600 M36: New York dates in Admin", () => {
  it("localStamp names a moment by New York date and time", () => {
    expect(localStamp(evening)).toBe("2026-11-28-21-30");
    expect(localStamp(new Date("2026-07-01T03:05:00Z"))).toBe("2026-06-30-23-05"); // summer time
  });

  it("Bookkeeping Stripe tab: an evening line and payout count on their New York day", async () => {
    await db.insert(schema.stripeBalanceLines).values([
      { id: "txn_evening", type: "charge", amountCents: 1000, netCents: 970, happenedAt: evening },
      { id: "txn_early", type: "charge", amountCents: 500, netCents: 485, happenedAt: new Date("2026-11-28T04:30:00Z") }, // 11:30 PM Nov 27 NY
    ]);
    await db.insert(schema.stripePayouts).values({ id: "po_evening", amountCents: 970, status: "paid", createdAt: evening });
    const { stripeBooks } = await import("@/lib/stripe-ops");
    const sat = await stripeBooks("2026-11-28", "2026-11-28");
    expect(sat.lines.map((l) => l.id)).toEqual(["txn_evening"]);
    expect(sat.payouts.map((p) => p.id)).toEqual(["po_evening"]);
    const sun = await stripeBooks("2026-11-29", "2026-11-29");
    expect(sun.lines).toHaveLength(0);
    expect(sun.payouts).toHaveLength(0);
    const fri = await stripeBooks("2026-11-27", "2026-11-27");
    expect(fri.lines.map((l) => l.id)).toEqual(["txn_early"]);
  });

  it("Payments report 'Last updated' and Customers 'Created' are New York times", async () => {
    const [c] = await db.insert(schema.customers).values({ phone: "+18455550136", name: "Test Evening", createdAt: evening }).returning();
    await db.insert(schema.orders).values({ customerId: c.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", status: "CONFIRMED", channel: "POS", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, updatedAt: evening } as typeof schema.orders.$inferInsert);
    const { reportFor } = await import("@/lib/reports");
    const pay = reportFor("payments", "owner");
    if ("error" in pay) throw new Error(pay.error);
    const [ps] = await pay.report.build({});
    expect(ps.rows[0][ps.header.indexOf("Last updated")]).toBe("2026-11-28 21:30");
    const cust = reportFor("customers", "owner");
    if ("error" in cust) throw new Error(cust.error);
    const [cs] = await cust.report.build({});
    const row = cs.rows.find((r) => r[0] === "Test Evening")!;
    expect(row[row.length - 1]).toBe("2026-11-28");
  });

  it("export, Directory and voicemail download file names use the New York date", () => {
    for (const f of ["src/app/api/admin/export/[report]/route.ts", "src/app/api/admin/directory/export/route.ts"]) {
      const s = readFileSync(f, "utf8");
      expect(s).toContain("const stamp = todayISO();");
      expect(s).not.toContain("toISOString().slice(0, 10)");
    }
    expect(readFileSync("src/app/api/admin/voicemail/[id]/audio/route.ts", "utf8")).toContain("localStamp(v.createdAt)");
  });
});
