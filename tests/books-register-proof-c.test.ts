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

    await set("booksTaxOverrideFlag", "on");
    const t = (await X.taxOverrides("2026-11-01", "2026-11-30"))!;
    expect(t).toHaveLength(1);
    expect(t[0].why).toContain("Tax-exempt booking (EX-123456)");
  });
});
