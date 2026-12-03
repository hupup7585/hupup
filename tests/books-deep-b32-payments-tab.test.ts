import { describe, expect, it, vi } from "vitest";

/* Books deep check B-32 (Dec 3, 2026): Money in, Payments: money received by method each day, week, month or year,
   refunds as minus; the totals equal the ledger; the download works by day and week too. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import * as B from "@/lib/books";
import { BOOK_GROUPS } from "@/lib/bookkeeping-tabs";

describe("Payments tab", () => {
  it("one of each method, a refund as minus; totals equal the ledger", async () => {
    const methods = ["cash", "check", "zelle", "card", "sola", "stripe", "other"] as const;
    for (const [i, m] of methods.entries()) await B.addEntry({ entryDate: "2027-07-0" + (1 + (i % 3)), kind: "income", amountCents: 1_000 * (i + 1), method: m, ...(m === "check" ? { checkNo: "1001" } : {}) }, null);
    await B.addEntry({ entryDate: "2027-07-03", kind: "refund", amountCents: 500, method: "cash" }, null);
    const R = await import("@/lib/books-reports");
    const entries = await R.entriesBetween("2027-07-01", "2027-07-31");
    const day = R.paymentsByMethod(entries, "day");
    expect(day.rows.map((r) => r.period)).toEqual(["2027-07-01", "2027-07-02", "2027-07-03"]);
    expect(day.methods).toEqual(["Cash", "Check", "Zelle", "Card", "Card (Sola)", "Stripe", "Other"]);
    expect(day.rows.find((r) => r.period === "2027-07-03")?.refundsCents).toBe(-500);
    const net = day.rows.reduce((t, r) => t + r.netCents, 0);
    const ledger = entries.reduce((t, e) => t + (e.kind === "refund" ? -e.amountCents : e.amountCents), 0);
    expect(net).toBe(ledger);
    expect(net).toBe(28_000 - 500);
    const week = R.paymentsByMethod(entries, "week");
    expect(week.rows.map((r) => r.period)).toEqual(["Week of 2027-06-27"]);
    expect(week.rows[0].netCents).toBe(net);
    const [sheet] = await R.buildBookReport("by-method", "2027-07-01", "2027-07-31", "month", "day");
    expect(sheet.rows).toHaveLength(3);
    expect(BOOK_GROUPS[0].tabs.map(([k]) => k)).toContain("payments");
  });
});
