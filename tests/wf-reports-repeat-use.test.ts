import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-11-1 (Dec 3, 2026): two more Owner reports, Repeat Customers and Item Use (unit-days booked / owned). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { REPORTS, REPORT_SECTION, reportFor } from "@/lib/reports";

beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  const [castle] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000, quantity: 2 }).returning();
  await db.insert(schema.products).values({ categoryId: cat.id, name: "Slide", priceCents: 10000, quantity: 1 });
  const [a] = await db.insert(schema.customers).values({ name: "Repeat One", phone: "+18455550711" }).returning();
  const [b] = await db.insert(schema.customers).values({ name: "Once Only", phone: "+18455550712" }).returning();
  const order = async (customerId: number, eventDate: string, pickupDate: string, status: "CONFIRMED" | "CANCELLED" = "CONFIRMED") => {
    const [o] = await db.insert(schema.orders).values({ status, channel: "POS", customerId, eventDate, pickupDate, subtotalCents: 10000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle.id, qty: 1, unitPriceCents: 10000 });
  };
  await order(a.id, "2027-07-05", "2027-07-06"); // 1 day
  await order(a.id, "2027-07-12", "2027-07-14"); // 2 days
  await order(b.id, "2027-07-20", "2027-07-21"); // 1 day
  await order(b.id, "2027-07-22", "2027-07-23", "CANCELLED"); // not counted
});
const P = { from: "2027-07-01", to: "2027-07-30" };

describe("WF-11-1 Repeat Customers", () => {
  it("lists only customers with more than one booked order, with the share who came back", async () => {
    const [summary, list] = await REPORTS["repeat-customers"].build(P);
    expect(list.rows).toEqual([["Repeat One", "+18455550711", 2, "2027-07-05", "2027-07-12", 200]]);
    expect(summary.rows).toEqual(expect.arrayContaining([["Customers who booked", 2], ["Booked more than once", 1], ["Share who came back", "50%"]]));
  });
});

describe("WF-11-1 Item Use", () => {
  it("unit-days booked over unit-days owned, per item", async () => {
    const [sheet] = await REPORTS["item-use"].build(P);
    // Castle: 1 + 2 + 1 = 4 unit-days of 2 units x 30 days = 6.7%; Slide: nothing booked
    expect(sheet.rows.filter((r) => r[0] === "Castle" || r[0] === "Slide")).toEqual([
      ["Castle", "Jumping balloons", 2, 30, 4, "6.7%"],
      ["Slide", "Jumping balloons", 1, 30, 0, "0%"],
    ]);
  });
});

describe("WF-11-1 access", () => {
  it("Owner only, each under its own Admin screen tick", () => {
    for (const k of ["repeat-customers", "item-use"]) {
      expect(reportFor(k, "secretary")).toMatchObject({ status: 403 });
      expect("report" in reportFor(k, "owner")).toBe(true);
      expect(REPORT_SECTION[k]).toMatch(/^\/admin\//);
    }
  });
});
