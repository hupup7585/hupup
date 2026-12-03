import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { incomeBySeason, seasonOf, seasonsOn } from "@/lib/books-seasons";

/* Books Spec P4-14 (Dec 3, 2026): Jewish calendar season labels for reports. */
describe("Books Spec P4-14: seasons", () => {
  it.each([
    ["2026-09-26", "Winter"], // Sukkos day 1 (Tishrei 15) is not Chol Hamoed
    ["2026-09-29", "Chol Hamoed Sukkos"], // Tishrei 18
    ["2026-12-05", "Chanukah"], // Kislev 25, 5787
    ["2026-12-12", "Chanukah"], // 8th day
    ["2026-12-13", "Winter"],
    ["2027-03-23", "Purim"], // Adar II 14, 5787 (leap year)
    ["2027-02-21", "Winter"], // Adar I 14 is not Purim in a leap year
    ["2027-04-25", "Chol Hamoed Pesach"], // Nisan 18
    ["2027-05-10", "Sefirah"],
    ["2027-05-25", "Lag Baomer"], // Iyar 18
    ["2027-07-22", "Three Weeks"], // Tammuz 17
    ["2027-08-15", "Bein Hazmanim"], // Av 12
    ["2027-09-01", "Bein Hazmanim"], // Av 29
    ["2027-09-10", "Elul"],
    ["2027-06-20", "Summer"],
  ])("%s is %s", (iso, want) => {
    expect(seasonOf(iso)).toBe(want);
  });
});

describe("Books Spec P4-14: income by season", () => {
  it("off to start; on: by the event date, before tax, less refunds", async () => {
    expect(await seasonsOn()).toBe(false);
    await saveSetting("booksSeasonReport", "on");
    expect(await seasonsOn()).toBe(true);
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-06", pickupDate: "2026-12-06", subtotalCents: 20000, totalCents: 21625, paidCents: 21625 }).returning();
    await addEntry({ entryDate: "2026-11-20", kind: "income", category: "Rentals", amountCents: 21625, taxCents: 1625, method: "cash", orderId: o.id } as never, null);
    await addEntry({ entryDate: "2026-11-25", kind: "refund", category: "Rentals", amountCents: 5406, taxCents: 406, method: "cash", orderId: o.id } as never, null);
    await addEntry({ entryDate: "2026-11-21", kind: "income", category: "Other", amountCents: 1000, method: "cash" } as never, null);
    expect(await incomeBySeason("2026-11-01", "2026-11-30")).toEqual([
      { season: "Chanukah", cents: 15000, bookings: 1 },
      { season: "Winter", cents: 1000, bookings: 0 },
    ]);
  });
});
