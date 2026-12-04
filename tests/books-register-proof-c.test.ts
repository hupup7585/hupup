import { describe, expect, it, vi } from "vitest";

/* Books register proof pass (Dec 3, 2026): A776 income account by category, A779 purchase orders in the accounting
   download, A781 tax overrides flagged. Each a Books Option, Off to start; the books and QuickBooks files unchanged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import * as X from "@/lib/books-accounting-extras";

const set = (k: string, v: string) => saveSetting(k as never, v as never);

describe("A776, A779, A781", () => {
  it("off: null; on: income split by category, purchase orders listed, tax-exempt and no-tax bookings flagged", async () => {
    const [c1] = await db.insert(schema.categories).values({ name: "Bounce Houses", slug: "pc-bounce" } as never).returning();
    const [c2] = await db.insert(schema.categories).values({ name: "Games", slug: "pc-games" } as never).returning();
    const [p1] = await db.insert(schema.products).values({ name: "Castle", slug: "pc-castle", categoryId: c1.id, priceCents: 30000 } as never).returning();
    const [p2] = await db.insert(schema.products).values({ name: "Popcorn", slug: "pc-pop", categoryId: c2.id, priceCents: 10000 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ customerName: "Cohen", customerPhone: "+18455550421", eventDate: "2026-11-10", pickupDate: "2026-11-10", channel: "phone", status: "CONFIRMED", subtotalCents: 40000, taxCents: 0, totalCents: 40000, taxExempt: true, exemptNumber: "EX-123456" } as never).returning();
    await db.insert(schema.orderItems).values([{ orderId: o.id, productId: p1.id, qty: 1, unitPriceCents: 30000 }, { orderId: o.id, productId: p2.id, qty: 1, unitPriceCents: 10000 }] as never);
    const [e] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-10", kind: "income", party: "Cohen", amountCents: 40000, orderId: o.id, method: "card" } as never).returning();
    await db.insert(schema.bookRecords).values({ kind: "purchase_order", title: "Party Supply Co", details: { vendorName: "Party Supply Co", items: "Popcorn kernels", number: "PO-7" }, amountCents: 12500, startsOn: "2026-11-05", status: "open" } as never);
    expect(await X.incomeByAccount("2026-11-01", "2026-11-30")).toBeNull();
    expect(await X.purchaseOrdersExport("2026-11-01", "2026-11-30")).toBeNull();
    expect(await X.taxOverrides("2026-11-01", "2026-11-30")).toBeNull();
    expect(X.parseCategoryAccounts("Games").error).toBeTruthy();

    await set("booksIncomeByCategory", "Bounce Houses: Bounce House Income");
    const inc = (await X.incomeByAccount("2026-11-01", "2026-11-30"))!;
    expect(inc.map((r) => [r.account, r.cents]).sort()).toEqual([["Bounce House Income", 30000], ["Rental Income", 10000]]);
    expect(inc.reduce((t, r) => t + r.cents, 0)).toBe(40000);
    expect(inc[0].entryId).toBe(e.id);

    await set("booksPoExport", "on");
    expect(await X.purchaseOrdersExport("2026-11-01", "2026-11-30")).toEqual([{ number: "PO-7", date: "2026-11-05", vendor: "Party Supply Co", items: "Popcorn kernels", amountCents: 12500, status: "open", bill: "" }]);
    // the bill that filled it (Bill Lines), and an undated purchase order counted on the day it was entered
    await db.insert(schema.bookRecords).values({ kind: "bill_lines", title: "Bill 41 lines", details: { billId: "41", lines: "[]", taxCents: "0", poNumber: "po-7" }, amountCents: 12500 } as never);
    await db.insert(schema.bookRecords).values({ kind: "purchase_order", title: "Rope Co", details: { vendorName: "Rope Co", items: "Stakes", number: "PO-8" }, amountCents: 3000, status: "open", createdAt: new Date("2026-11-20T15:00:00Z") } as never);
    const pos = (await X.purchaseOrdersExport("2026-11-01", "2026-11-30"))!;
    expect(pos.map((p) => [p.number, p.date, p.bill])).toEqual([["PO-7", "2026-11-05", "Bill 41"], ["PO-8", "2026-11-20", ""]]);

    await set("booksTaxOverrideFlag", "on");
    const t = (await X.taxOverrides("2026-11-01", "2026-11-30"))!;
    expect(t).toHaveLength(1);
    expect(t[0].why).toContain("Tax-exempt booking (EX-123456)");
  });
});

import { planReport } from "@/lib/books-plan-exports";
import { readFileSync } from "node:fs";

describe("A765, A769, A771", () => {
  it("A769 fulfillment: off null; on: items going out on the event day and coming back on the pickup day", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Fulfil Cat", slug: "pc-fulfil" } as never).returning();
    const [p] = await db.insert(schema.products).values({ name: "Slide", slug: "pc-slide", categoryId: c.id, priceCents: 15000, quantity: 3 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ customerName: "Levy", customerPhone: "+18455550431", eventDate: "2026-12-06", pickupDate: "2026-12-07", channel: "phone", status: "CONFIRMED", subtotalCents: 30000, totalCents: 30000 } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 2, unitPriceCents: 15000 } as never);
    expect(await planReport("fulfillment", "2026-12-01", "2026-12-31", "2026-12-03")).toBeNull();
    await set("booksRptFulfillment", "on");
    const r = (await planReport("fulfillment", "2026-12-01", "2026-12-31", "2026-12-03"))!;
    expect(r[0].rows).toEqual([["2026-12-06", "Going out", "Slide", 2, 1], ["2026-12-07", "Coming back", "Slide", 2, 1]]);
  });
  it("A771 inventory totals row; A765 amount due line only while its option is on", async () => {
    await set("booksRptInventory", "on");
    const r = (await planReport("inventory", "2026-12-01", "2026-12-31", "2026-12-03"))!;
    const last = r[0].rows[r[0].rows.length - 1];
    expect(last[0]).toBe("Total");
    const units = r[0].rows.slice(0, -1).reduce((t, x) => t + (Number(x[2]) || 0), 0);
    expect(last[2]).toBe(units);
    const src = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(src).toMatch(/booksOptionNow\("booksOrderListDue"\)\) === "on"/);
    expect(src).toMatch(/\{dueLineOn && [^\n]*\n\s*<div data-amount-due/);
  });
});

import { expectedWindow } from "@/lib/books-more-reports";
import { addDaysISO } from "@/lib/jewish-calendar";

describe("A762: money expected window", () => {
  it("empty: next 92 days (today); this quarter; next quarter, across the year end", async () => {
    expect(expectedWindow("2026-12-04", "", addDaysISO)).toEqual({ from: "2026-12-04", to: addDaysISO("2026-12-04", 92) });
    expect(expectedWindow("2026-12-04", "thisQuarter", addDaysISO)).toEqual({ from: "2026-12-04", to: "2026-12-31" });
    expect(expectedWindow("2026-12-04", "nextQuarter", addDaysISO)).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(expectedWindow("2026-05-10", "thisQuarter", addDaysISO)).toEqual({ from: "2026-05-10", to: "2026-06-30" });
    expect(expectedWindow("2026-05-10", "nextQuarter", addDaysISO)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(expectedWindow("2026-08-01", "nextQuarter", addDaysISO)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });
});
