import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check 06:00 M36 rest (Nov 28, 2026): Admin dates are New York dates, never the UTC clock. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { localStamp } from "@/lib/dates";
import { stripeBooks } from "@/lib/stripe-ops";
import { reportFor } from "@/lib/reports";

describe("M36: New York dates", () => {
  it("localStamp shows New York time (8:30 PM on Nov 27 is still Nov 27; summer time too)", () => {
    expect(localStamp(new Date("2026-11-28T01:30:00Z"))).toBe("2026-11-27 20:30");
    expect(localStamp(new Date("2026-07-04T03:05:00Z"))).toBe("2026-07-03 23:05");
  });
  it("the Stripe tab puts an 8 PM payout and fee on its New York day", async () => {
    const eveningNov27 = new Date("2026-11-28T01:00:00Z"); // 8 PM Nov 27 in New York
    const morningNov28 = new Date("2026-11-28T14:00:00Z");
    await db.insert(schema.stripePayouts).values([
      { id: "po_evening", amountCents: 1000, status: "paid", createdAt: eveningNov27 },
      { id: "po_morning", amountCents: 2000, status: "paid", createdAt: morningNov28 },
    ]);
    await db.insert(schema.stripeBalanceLines).values({ id: "txn_evening", type: "charge", amountCents: 1000, netCents: 970, happenedAt: eveningNov27 });
    const nov27 = await stripeBooks("2026-11-27", "2026-11-27");
    expect(nov27.payouts.map((p) => p.id)).toEqual(["po_evening"]);
    expect(nov27.lines.map((l) => l.id)).toEqual(["txn_evening"]);
    const nov28 = await stripeBooks("2026-11-28", "2026-11-28");
    expect(nov28.payouts.map((p) => p.id)).toEqual(["po_morning"]);
    expect(nov28.lines).toHaveLength(0);
  });
  it("the Payments report runs and shows 'Last updated' in New York time", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "M36 Test", phone: "+18455550136" }).returning();
    await db.insert(schema.orders).values({ customerId: c.id, eventDate: "2026-11-29", pickupDate: "2026-11-30", status: "CONFIRMED", channel: "web", subtotalCents: 10000, paidCents: 10000, updatedAt: new Date("2026-11-28T01:30:00Z") } as typeof schema.orders.$inferInsert);
    const found = reportFor("payments", "owner");
    if ("error" in found) throw new Error(found.error);
    const [sheet] = await found.report.build({});
    const row = sheet.rows.find((r) => r[3] === "M36 Test")!;
    expect(row.at(-1)).toBe("2026-11-27 20:30");
  });
  it("export file names and the Payments 'Last updated' column use New York time", () => {
    for (const f of ["src/app/api/admin/export/[report]/route.ts", "src/app/api/admin/directory/export/route.ts", "src/app/api/admin/voicemail/[id]/audio/route.ts"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/toISOString\(\)\.slice/);
    }
    expect(readFileSync("src/lib/reports.ts", "utf8")).toContain("o.updated_at AT TIME ZONE ${TZ}");
  });
});
