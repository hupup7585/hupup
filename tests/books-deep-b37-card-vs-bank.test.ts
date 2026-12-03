import { describe, expect, it, vi } from "vitest";

/* Books deep check B-37 (Dec 3, 2026): card money vs bank: each Stripe payout (actual fees) and Sola deposit (estimated
   fees) with the bank line, matched or not, and the difference. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";

describe("card money vs bank", () => {
  it("matched and unmatched payouts and deposits", async () => {
    await saveSetting("solaFeePercent", "3");
    await saveSetting("solaFeeCents", "0");
    const at = (d: string) => new Date(`${d}T16:00:00Z`);
    await db.insert(schema.stripePayouts).values([
      { id: "po_1", amountCents: 9_400, status: "paid", arrivalDate: at("2027-10-04"), createdAt: at("2027-10-02") },
      { id: "po_2", amountCents: 5_000, status: "paid", arrivalDate: at("2027-10-11"), createdAt: at("2027-10-09") },
    ]);
    await db.insert(schema.stripeBalanceLines).values([
      { id: "txn_1", type: "charge", amountCents: 10_000, feeCents: 320, netCents: 9_680, payoutId: "po_1", happenedAt: at("2027-10-01") },
      { id: "txn_2", type: "refund", amountCents: -280, feeCents: 0, netCents: -280, payoutId: "po_1", happenedAt: at("2027-10-01") },
      { id: "txn_3", type: "charge", amountCents: 5_200, feeCents: 200, netCents: 5_000, payoutId: "po_2", happenedAt: at("2027-10-08") },
    ]);
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-10-05", description: "STRIPE", amountCents: 9_400 });
    const s1 = await B.addEntry({ entryDate: "2027-10-06", kind: "income", amountCents: 10_000, method: "sola" }, null);
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-10-07", description: "SOLA", amountCents: 9_690, status: "matched", matchedEntryIds: [s1.id] });
    await B.addEntry({ entryDate: "2027-10-08", kind: "income", amountCents: 2_000, method: "sola" }, null);
    const R = await import("@/lib/books-reports");
    const rows = await R.payoutReconciliation("2027-10-01", "2027-10-31");
    expect(rows.map((r) => [r.provider, r.ref, r.grossCents, r.refundsCents, r.feesCents, r.feesEstimated, r.expectedCents, r.bankCents, r.matched, r.differenceCents])).toEqual([
      ["Stripe", "po_1", 10_000, 280, 320, false, 9_400, 9_400, true, 0],
      ["Sola", `Bank line ${rows[1].ref.split(" ").pop()}`, 10_000, 0, 300, true, 9_700, 9_690, true, -10],
      ["Sola", "Payments of 2027-10-08", 2_000, 0, 60, true, 1_940, null, false, null],
      ["Stripe", "po_2", 5_200, 0, 200, false, 5_000, null, false, null],
    ]);
    const [sheet] = await R.buildBookReport("payouts", "2027-10-01", "2027-10-31");
    expect(sheet.rows).toHaveLength(4);
  });
});
