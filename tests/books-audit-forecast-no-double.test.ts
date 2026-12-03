import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026): the 90-day cash forecast counted an invoice made from an upcoming booking twice, once as
   the booking's balance due and once as an open invoice. Now it counts once; an invoice with no booking, or for a booking
   already past, still counts. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { cashForecast } from "@/lib/books-planning";

const order = async (v: Partial<typeof schema.orders.$inferInsert>) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 10000, totalCents: 10000, paidCents: 0, ...v }).returning())[0];
const invoice = (v: Record<string, unknown>) => db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "A", issueDate: "2026-12-01", dueDate: "2026-12-15", ...v } as never);
const inflow = (f: Awaited<ReturnType<typeof cashForecast>>) => f.weeks.reduce((t, w) => t + w.inCents, 0);

describe("Books audit: the cash forecast counts a booking's invoice once", () => {
  it("an upcoming booking with its invoice: once; a stand-alone invoice and a past booking's invoice: counted", async () => {
    const up = await order({});
    await invoice({ amountCents: 10000, orderId: up.id });
    expect(inflow(await cashForecast("2026-12-03"))).toBe(10000);
    await invoice({ amountCents: 2500 });
    const past = await order({ eventDate: "2026-11-20", pickupDate: "2026-11-21", totalCents: 4000, subtotalCents: 4000 });
    await invoice({ amountCents: 4000, orderId: past.id });
    expect(inflow(await cashForecast("2026-12-03"))).toBe(16500);
  });
});

/* Books deep audit (Dec 3, 2026; rule R2): Free to Spend's 30 days of bills is a Books Options field; empty keeps 30. */
describe("Books audit: Free to Spend bill days", () => {
  it("empty: bills due in 30 days; set: that many days; the field checks its number", async () => {
    const { saveSetting } = await import("@/lib/settings");
    const { freeToSpend } = await import("@/lib/books-planning");
    const { BOOKS_OPTIONS } = await import("@/lib/books-options");
    await db.insert(schema.bookBills).values([
      { vendor: "Near", amountCents: 1000, billDate: "2026-12-01", dueDate: "2026-12-20" },
      { vendor: "Far", amountCents: 5000, billDate: "2026-12-01", dueDate: "2027-01-20" },
    ] as never);
    expect(await freeToSpend("2026-12-03")).toMatchObject({ billDays: 30, billsCents: 1000 });
    await saveSetting("booksFreeToSpendDays", "60");
    expect(await freeToSpend("2026-12-03")).toMatchObject({ billDays: 60, billsCents: 6000 });
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksFreeToSpendDays")!;
    expect(o.text!.check!("")).toBeNull();
    expect(o.text!.check!("91")).toBeTruthy();
  });
});
