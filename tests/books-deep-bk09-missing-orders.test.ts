import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-09 (Dec 3, 2026): orders missing from the books. No check by default; the report finds a seeded
   missing order and leaves out cancelled orders and test customers; the report and the weekly email write nothing;
   Add to Books books only after the Owner's click. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const mail = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, _s: string, text: string) => (mail.sent.push(text), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { recordBookingPayment } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import * as M from "@/lib/books-missing-orders";

process.env.ADMIN_EMAIL = "owner@example.com";
const made = new Date("2027-03-02T16:00:00Z");
async function order(paid: number, opts: { status?: string; test?: boolean } = {}) {
  const [c] = await db.insert(schema.customers).values({ name: opts.test ? "Test" : "Real", isTest: Boolean(opts.test) }).returning();
  const [o] = await db.insert(schema.orders).values({ status: (opts.status ?? "CONFIRMED") as never, channel: "POS", customerId: c.id, eventDate: "2027-03-10", pickupDate: "2027-03-10", subtotalCents: 10_000, totalCents: 10_000, paidCents: paid, paymentMethod: "cash", createdAt: made }).returning();
  return o.id;
}
const bookCount = async () => (await db.select().from(schema.bookEntries)).length;

describe("orders missing from the books", () => {
  it("off by default", async () => {
    expect(await M.missingOrdersMode()).toEqual({ report: false, weekly: false, button: false });
    expect(await M.weeklyMissingOrdersEmail(new Date("2027-03-07T14:00:00Z"))).toEqual({ sent: false, off: true });
  });

  it("the report finds the missing order; cancelled and test orders are left out; it writes nothing", async () => {
    const booked = await order(10_000);
    await recordBookingPayment(booked, 10_000, "cash", "c1", "2027-03-02");
    const missing = await order(6_000);
    await order(5_000, { status: "CANCELLED" });
    await order(5_000, { test: true });
    const before = await bookCount();
    const rows = await M.missingOrders("2027-03-01", "2027-03-05");
    expect(rows.map((r) => [r.orderId, r.missingCents])).toEqual([[missing, 6_000]]);
    expect(await bookCount()).toBe(before);
  });

  it("periods", async () => {
    expect(await M.missingPeriodRange("3w", "2027-03-22")).toEqual({ from: "2027-03-01", to: "2027-03-22" });
    expect(await M.missingPeriodRange("5w", "2027-03-22")).toEqual({ from: "2027-02-15", to: "2027-03-22" });
    expect(await M.missingPeriodRange("custom", "2027-03-22", { from: "2027-01-01", to: "2027-01-31" })).toEqual({ from: "2027-01-01", to: "2027-01-31" });
  });

  it("weekly email: once a week, held on Shabbos, writes no entries", async () => {
    await saveSetting("booksMissingOrders", "weekly");
    const before = await bookCount();
    expect(await M.weeklyMissingOrdersEmail(new Date("2027-03-05T23:30:00Z"))).toEqual({ sent: false, held: true }); // Friday 6:30 PM, after candle lighting
    expect(await M.weeklyMissingOrdersEmail(new Date("2027-03-06T16:00:00Z"))).toEqual({ sent: false, held: true });
    expect((await M.weeklyMissingOrdersEmail(new Date("2027-03-07T14:00:00Z"))).sent).toBe(true);
    expect(mail.sent.at(-1)).toContain("paid $60");
    expect((await M.weeklyMissingOrdersEmail(new Date("2027-03-08T14:00:00Z"))).sent).toBe(false);
    expect(await bookCount()).toBe(before);
  });

  it("Add to Books: only with the button on, only the Owner, only what is missing, once", async () => {
    const id = (await M.missingOrders("2027-03-01", "2027-03-05"))[0].orderId;
    await expect(M.addMissingOrderToBooks(id, null, "owner")).rejects.toThrow("off");
    await saveSetting("booksMissingOrders", "weeklyButton");
    await expect(M.addMissingOrderToBooks(id, null, "staff")).rejects.toThrow("Only the Owner");
    expect(await M.addMissingOrderToBooks(id, null, "owner")).toBe(6_000);
    await expect(M.addMissingOrderToBooks(id, null, "owner")).rejects.toThrow("Nothing is missing");
    const e = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    expect(e.map((x) => [x.kind, x.amountCents, x.method])).toEqual([["income", 6_000, "cash"]]);
  });
});
