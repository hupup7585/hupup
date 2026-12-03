import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-10 (Dec 3, 2026): monthly goals and a scorecard; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { parseGoals } from "@/lib/books-goals-parse";
import { scorecard } from "@/lib/books-goals";

describe("Books Spec P5-10: goals", () => {
  it("parses goal lines", () => {
    expect(parseGoals("Income = $30,000\nbookings = 80").goals).toEqual([{ name: "Income", value: 3000000 }, { name: "Bookings", value: 80 }]);
    expect(parseGoals("Profit = 5").error).toMatch(/Goal = number/);
    expect(parseGoals("Income = 1\nincome = 2").error).toMatch(/twice/);
  });

  it("off to start; on: the month against each goal", async () => {
    expect(await scorecard("2026-11")).toBeNull();
    await saveSetting("booksGoals", "Income = 300\nBookings = 2\nAverage Booking = 100\nExpenses at Most = 50");
    for (const d of ["2026-11-05", "2026-11-20"]) await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: d, pickupDate: d, subtotalCents: 1, totalCents: 1, paidCents: 0 });
    await db.insert(schema.orders).values({ status: "CANCELLED", channel: "PHONE", eventDate: "2026-11-21", pickupDate: "2026-11-21", subtotalCents: 1, totalCents: 1, paidCents: 0 });
    await addEntry({ entryDate: "2026-11-03", kind: "income", category: "Rentals", amountCents: 32500, taxCents: 2500, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-11-04", kind: "expense", category: "Fuel", amountCents: 6000, method: "cash" } as never, null);
    const s = (await scorecard("2026-11"))!;
    expect(s).toEqual([
      { name: "Income", goal: 30000, actual: 30000, met: true, money: true },
      { name: "Bookings", goal: 2, actual: 2, met: true, money: false },
      { name: "Average Booking", goal: 10000, actual: 15000, met: true, money: true },
      { name: "Expenses at Most", goal: 5000, actual: 6000, met: false, money: true },
    ]);
  });
});
